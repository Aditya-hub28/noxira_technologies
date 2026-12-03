const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');

const ROLES = ['SUPER_ADMIN', 'ISSUER', 'VIEWER'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;

function publicAdmin(a) {
  return {
    id: a._id,
    name: a.name,
    email: a.email,
    role: a.role,
    isActive: a.isActive,
    lastLoginAt: a.lastLoginAt || null,
    createdAt: a.createdAt
  };
}

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
    return `Password must be at least ${MIN_PASSWORD} characters.`;
  }
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    return 'Password must contain at least one letter and one number.';
  }
  if (pw.length > 128) return 'Password is too long (max 128 characters).';
  return null;
}

async function audit(req, action, target, summary) {
  await AuditLog.create({
    actorId: req.admin._id,
    actorType: 'ADMIN',
    action,
    targetEntity: 'ADMIN',
    targetId: target._id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
    summary
  });
}

// True when changing this admin (deactivate, delete, demote) would leave no active SUPER_ADMIN.
async function isLastActiveSuperAdmin(admin) {
  if (admin.role !== 'SUPER_ADMIN' || !admin.isActive) return false;
  const others = await Admin.countDocuments({ _id: { $ne: admin._id }, role: 'SUPER_ADMIN', isActive: true });
  return others === 0;
}

exports.listAdmins = async (req, res, next) => {
  try {
    const admins = await Admin.find().sort({ createdAt: 1 });
    res.json({ success: true, admins: admins.map(publicAdmin) });
  } catch (err) { next(err); }
};

exports.createAdmin = async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    const { role, password } = req.body;
    if (!name || name.length > 100) return fail(res, 400, 'Name is required (max 100 characters).');
    if (!EMAIL_RE.test(email)) return fail(res, 400, 'Enter a valid email address.');
    if (!ROLES.includes(role)) return fail(res, 400, `Role must be one of ${ROLES.join(', ')}.`);
    const pwErr = checkPassword(password);
    if (pwErr) return fail(res, 400, pwErr);
    if (await Admin.findOne({ email })) return fail(res, 409, 'An admin with this email already exists.');

    const admin = await Admin.create({
      name,
      email,
      role,
      isActive: true,
      passwordHash: await Admin.hashPassword(password)
    });
    await audit(req, 'ADMIN_CREATED', admin, `Admin ${req.admin.email} created ${role} account ${email}`);
    res.status(201).json({ success: true, admin: publicAdmin(admin) });
  } catch (err) { next(err); }
};

exports.updateAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return fail(res, 400, 'Invalid admin id.');
    const admin = await Admin.findById(id);
    if (!admin) return fail(res, 404, 'Admin not found.');
    const isSelf = String(admin._id) === String(req.admin._id);
    const changes = [];

    // Email, name and role are fixed at creation. To change them, remove the member and add again.
    for (const locked of ['email', 'name', 'role']) {
      if (req.body[locked] !== undefined) return fail(res, 400, `${locked} cannot be changed after the account is created.`);
    }

    if (req.body.isActive !== undefined && Boolean(req.body.isActive) !== admin.isActive) {
      const next = Boolean(req.body.isActive);
      if (!next) {
        if (isSelf) return fail(res, 400, 'You cannot deactivate your own account.');
        if (await isLastActiveSuperAdmin(admin)) return fail(res, 400, 'Cannot deactivate the last active Super Admin.');
      }
      admin.isActive = next; changes.push(next ? 'activated' : 'deactivated');
    }
    if (req.body.password !== undefined && req.body.password !== '') {
      const pwErr = checkPassword(req.body.password);
      if (pwErr) return fail(res, 400, pwErr);
      admin.passwordHash = await Admin.hashPassword(req.body.password);
      admin.passwordChangedAt = new Date();
      changes.push('password');
    }
    if (changes.length === 0) return fail(res, 400, 'No changes to save.');

    await admin.save();
    await audit(req, 'ADMIN_UPDATED', admin, `Admin ${req.admin.email} updated ${admin.email}: ${changes.join(', ')}`);
    // Changing your own password here also ends your current session; sign in again.
    res.json({ success: true, admin: publicAdmin(admin), changed: changes });
  } catch (err) { next(err); }
};

exports.deleteAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return fail(res, 400, 'Invalid admin id.');
    const admin = await Admin.findById(id);
    if (!admin) return fail(res, 404, 'Admin not found.');
    if (String(admin._id) === String(req.admin._id)) return fail(res, 400, 'You cannot remove your own account.');
    if (await isLastActiveSuperAdmin(admin)) return fail(res, 400, 'Cannot remove the last active Super Admin.');
    await Admin.deleteOne({ _id: admin._id });
    await audit(req, 'ADMIN_REMOVED', admin, `Admin ${req.admin.email} removed ${admin.role} account ${admin.email}`);
    res.json({ success: true });
  } catch (err) { next(err); }
};

// The signed-in Super Admin changes their own password. Needs the current password.
exports.changeOwnCredentials = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (req.body.newEmail !== undefined) return fail(res, 400, 'Email cannot be changed after the account is created.');
    if (typeof currentPassword !== 'string' || !currentPassword) return fail(res, 400, 'Enter your current password.');
    if (!newPassword) return fail(res, 400, 'Enter a new password.');
    const admin = await Admin.findById(req.admin._id);
    if (!admin || !(await admin.comparePassword(currentPassword))) return fail(res, 401, 'Current password is incorrect.');

    const changes = [];
    if (newPassword) {
      const pwErr = checkPassword(newPassword);
      if (pwErr) return fail(res, 400, pwErr);
      admin.passwordHash = await Admin.hashPassword(newPassword);
      admin.passwordChangedAt = new Date();
      changes.push('password');
    }
    if (changes.length === 0) return fail(res, 400, 'No changes to save.');
    await admin.save();
    await audit(req, 'ADMIN_SELF_UPDATED', admin, `Admin ${admin.email} changed own password`);

    // Fresh session so the user stays signed in; older sessions stop working after a password change.
    const token = jwt.sign({ id: admin._id, email: admin.email, role: admin.role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
    res.cookie('token', token, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000
    });
    res.json({ success: true, token, admin: publicAdmin(admin), changed: changes });
  } catch (err) { next(err); }
};
