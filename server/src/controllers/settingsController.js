const Setting = require('../models/Setting');

/**
 * Validates a Google Form URL strictly according to requirements:
 * - Must be valid URL parseable by `new URL()`
 * - Protocol must be https:
 * - No userinfo (@)
 * - Hostname must be exactly 'docs.google.com' (path starts with /forms/) or 'forms.gle'
 * - Rejects http, userinfo, evil-prefix/suffix hostnames, etc.
 */
function validateGoogleFormUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { valid: false, message: 'URL must be a string.' };
  }

  const trimmed = rawUrl.trim();
  if (trimmed === '') {
    return { valid: true, url: '' };
  }

  if (trimmed.includes('@')) {
    return { valid: false, message: "Invalid Google Form URL: Userinfo ('@') is not allowed." };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    return { valid: false, message: 'Invalid Google Form URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, message: 'Invalid Google Form URL: Must use secure HTTPS protocol.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, message: 'Invalid Google Form URL: Userinfo is not allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'docs.google.com' && hostname !== 'forms.gle') {
    return { valid: false, message: 'Invalid Google Form URL: Hostname must be docs.google.com or forms.gle.' };
  }

  if (hostname === 'docs.google.com') {
    if (!parsed.pathname.startsWith('/forms/')) {
      return { valid: false, message: 'Invalid Google Form URL: docs.google.com path must start with /forms/.' };
    }
  }

  return { valid: true, url: trimmed };
}

/**
 * Normalizes a WhatsApp number to digits only, with country code (e.g. 919876543210).
 * Accepts input like "+91 98765 43210". Empty input clears the number.
 * Valid length is 8 to 15 digits (E.164 maximum).
 */
function normalizeWhatsappNumber(raw) {
  if (raw === undefined || raw === null) return { valid: true, number: '' };
  if (typeof raw !== 'string') {
    return { valid: false, message: 'WhatsApp number must be text.' };
  }
  const trimmed = raw.trim();
  if (trimmed === '') return { valid: true, number: '' };
  if (!/^\+?[\d\s\-()]+$/.test(trimmed)) {
    return { valid: false, message: 'WhatsApp number can only contain digits, spaces, dashes, brackets and a leading +.' };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return { valid: false, message: 'Enter the full number with country code, for example +91 98765 43210.' };
  }
  return { valid: true, number: digits };
}

/**
 * Validates a WhatsApp group invite link: https://chat.whatsapp.com/<code>. Empty clears it.
 */
function validateWhatsappGroupUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null) return { valid: true, url: '' };
  if (typeof rawUrl !== 'string') return { valid: false, message: 'Link must be text.' };
  const trimmed = rawUrl.trim();
  if (trimmed === '') return { valid: true, url: '' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    return { valid: false, message: 'Invalid WhatsApp group link format.' };
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hostname.toLowerCase() !== 'chat.whatsapp.com') {
    return { valid: false, message: 'Use a WhatsApp group invite link that starts with https://chat.whatsapp.com/' };
  }
  if (!/^\/[A-Za-z0-9]{10,}\/?$/.test(parsed.pathname)) {
    return { valid: false, message: 'That does not look like a WhatsApp group invite link.' };
  }
  return { valid: true, url: trimmed };
}

const MAX_CONTACT_NUMBERS = 5;

/**
 * Normalizes a list of contact (call) numbers to digit strings with country code.
 * Accepts an array of strings. Empty entries are dropped, duplicates removed,
 * maximum MAX_CONTACT_NUMBERS. Empty list clears all.
 */
function normalizeContactNumbers(raw) {
  if (raw === undefined || raw === null) return { valid: true, numbers: [] };
  if (!Array.isArray(raw)) {
    return { valid: false, message: 'Contact numbers must be a list.' };
  }
  const numbers = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim() === '') continue;
    const r = normalizeWhatsappNumber(item);
    if (!r.valid) {
      return { valid: false, message: r.message.replace('WhatsApp number', 'Contact number') };
    }
    if (r.number && !numbers.includes(r.number)) numbers.push(r.number);
  }
  if (numbers.length > MAX_CONTACT_NUMBERS) {
    return { valid: false, message: `You can add up to ${MAX_CONTACT_NUMBERS} contact numbers.` };
  }
  return { valid: true, numbers };
}

/**
 * Public route: GET /api/v1/settings/public
 * Returns only { success, googleForm1Url, whatsappNumber, contactNumbers } - no other settings exposed.
 */
async function getPublicSettings(req, res, next) {
  try {
    const setting = await Setting.findOne({ key: 'site' }).lean();
    res.json({
      success: true,
      googleForm1Url: setting?.googleForm1Url || '',
      whatsappNumber: setting?.whatsappNumber || '',
      contactNumbers: Array.isArray(setting?.contactNumbers) ? setting.contactNumbers : []
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: GET /api/v1/admin/settings/google-form-1
 */
async function getAdminGoogleForm1(req, res, next) {
  try {
    const setting = await Setting.findOne({ key: 'site' }).lean();
    res.json({
      success: true,
      googleForm1Url: setting?.googleForm1Url || ''
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: PUT /api/v1/admin/settings/google-form-1
 * Protected by requireAuth + requireRole(['SUPER_ADMIN'])
 * Accepts { url }
 */
async function updateGoogleForm1(req, res, next) {
  try {
    const { url } = req.body || {};

    if (url === undefined || url === null || (typeof url === 'string' && url.trim() === '')) {
      const setting = await Setting.findOneAndUpdate(
        { key: 'site' },
        { $set: { googleForm1Url: '' } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      return res.json({
        success: true,
        message: 'Google Form 1 link cleared successfully.',
        googleForm1Url: setting.googleForm1Url
      });
    }

    const validation = validateGoogleFormUrl(url);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: validation.message
      });
    }

    const setting = await Setting.findOneAndUpdate(
      { key: 'site' },
      { $set: { googleForm1Url: validation.url } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json({
      success: true,
      message: 'Google Form 1 link updated successfully.',
      googleForm1Url: setting.googleForm1Url
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: GET /api/v1/admin/settings/whatsapp
 */
async function getAdminWhatsapp(req, res, next) {
  try {
    const setting = await Setting.findOne({ key: 'site' }).lean();
    res.json({ success: true, whatsappNumber: setting?.whatsappNumber || '' });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: PUT /api/v1/admin/settings/whatsapp
 * Protected by requireAuth + requireRole(['SUPER_ADMIN'])
 * Accepts { number }. Empty clears it.
 */
async function updateWhatsapp(req, res, next) {
  try {
    const { number } = req.body || {};
    const result = normalizeWhatsappNumber(number);
    if (!result.valid) {
      return res.status(400).json({ success: false, message: result.message });
    }
    const setting = await Setting.findOneAndUpdate(
      { key: 'site' },
      { $set: { whatsappNumber: result.number } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.json({
      success: true,
      message: result.number ? 'WhatsApp number updated successfully.' : 'WhatsApp number cleared successfully.',
      whatsappNumber: setting.whatsappNumber
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: GET /api/v1/admin/settings/contact-numbers
 */
async function getAdminContactNumbers(req, res, next) {
  try {
    const setting = await Setting.findOne({ key: 'site' }).lean();
    res.json({ success: true, contactNumbers: setting?.contactNumbers || [] });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin route: PUT /api/v1/admin/settings/contact-numbers
 * Accepts { numbers: string[] }. Empty list clears all.
 */
async function updateContactNumbers(req, res, next) {
  try {
    const { numbers } = req.body || {};
    const result = normalizeContactNumbers(numbers);
    if (!result.valid) {
      return res.status(400).json({ success: false, message: result.message });
    }
    const setting = await Setting.findOneAndUpdate(
      { key: 'site' },
      { $set: { contactNumbers: result.numbers } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.json({
      success: true,
      message: result.numbers.length ? 'Contact numbers updated successfully.' : 'Contact numbers cleared successfully.',
      contactNumbers: setting.contactNumbers
    });
  } catch (error) {
    next(error);
  }
}

/** Admin route: GET /api/v1/admin/settings/whatsapp-group */
async function getAdminWhatsappGroup(req, res, next) {
  try {
    const setting = await Setting.findOne({ key: 'site' }).lean();
    res.json({ success: true, whatsappGroupUrl: setting?.whatsappGroupUrl || '' });
  } catch (error) {
    next(error);
  }
}

/** Admin route: PUT /api/v1/admin/settings/whatsapp-group. Accepts { url }. Empty clears it. */
async function updateWhatsappGroup(req, res, next) {
  try {
    const { url } = req.body || {};
    const result = validateWhatsappGroupUrl(url);
    if (!result.valid) {
      return res.status(400).json({ success: false, message: result.message });
    }
    const setting = await Setting.findOneAndUpdate(
      { key: 'site' },
      { $set: { whatsappGroupUrl: result.url } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.json({
      success: true,
      message: result.url ? 'WhatsApp group link updated successfully.' : 'WhatsApp group link cleared successfully.',
      whatsappGroupUrl: setting.whatsappGroupUrl
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  validateWhatsappGroupUrl,
  getAdminWhatsappGroup,
  updateWhatsappGroup,
  normalizeContactNumbers,
  getAdminContactNumbers,
  updateContactNumbers,
  normalizeWhatsappNumber,
  getAdminWhatsapp,
  updateWhatsapp,
  validateGoogleFormUrl,
  getPublicSettings,
  getAdminGoogleForm1,
  updateGoogleForm1
};
