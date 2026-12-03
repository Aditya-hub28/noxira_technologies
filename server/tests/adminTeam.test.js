process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');
const env = require('../src/config/env');
const { app } = require('../src/index');
const Admin = require('../src/models/Admin');
const AuditLog = require('../src/models/AuditLog');

/**
 * Team page API: only SUPER_ADMIN can add, list, edit, deactivate, remove admins
 * and change their own credentials. Isolated: in-memory MongoDB, synthetic admins.
 */
(async () => {
  const mongod = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongod.getUri());
    await Promise.all([Admin.init(), AuditLog.init()]);
    const owner = await Admin.create({ name: 'Owner', email: 'owner@example.invalid', role: 'SUPER_ADMIN', isActive: true, passwordHash: await Admin.hashPassword('OwnerPass123') });
    const tokenFor = (a) => jwt.sign({ id: a.id }, env.JWT_SECRET);
    server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const call = async (token, method, path, body) => {
      const res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      return { status: res.status, data: await res.json().catch(() => ({})), res };
    };
    const T = tokenFor(owner);

    // 1. No token: 401
    assert.strictEqual((await call(null, 'GET', '/admin/team')).status, 401);

    // 2. Create validation
    const base1 = { name: 'Riya', email: 'riya@example.invalid', role: 'ISSUER', password: 'RiyaPass12345' };
    assert.strictEqual((await call(T, 'POST', '/admin/team', { ...base1, email: 'nope' })).status, 400);
    assert.strictEqual((await call(T, 'POST', '/admin/team', { ...base1, role: 'GOD' })).status, 400);
    assert.strictEqual((await call(T, 'POST', '/admin/team', { ...base1, password: 'short1' })).status, 400);
    assert.strictEqual((await call(T, 'POST', '/admin/team', { ...base1, password: 'onlyletterspassword' })).status, 400);
    assert.strictEqual((await call(T, 'POST', '/admin/team', { ...base1, name: '' })).status, 400);

    // 3. Create works; password is bcrypt-hashed, never returned
    const created = await call(T, 'POST', '/admin/team', { ...base1, email: 'Riya@Example.invalid ' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.data.admin.email, 'riya@example.invalid');
    assert.ok(!JSON.stringify(created.data).includes('passwordHash'));
    assert.ok(!JSON.stringify(created.data).includes('RiyaPass12345'));
    const riyaDoc = await Admin.findById(created.data.admin.id);
    assert.ok(riyaDoc.passwordHash.startsWith('$2'), 'bcrypt hash stored');
    assert.ok(await riyaDoc.comparePassword('RiyaPass12345'));
    assert.strictEqual((await call(T, 'POST', '/admin/team', base1)).status, 409, 'duplicate email');

    // 4. List
    const list = await call(T, 'GET', '/admin/team');
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.data.admins.length, 2);
    assert.ok(list.data.admins.every((a) => !('passwordHash' in a)));

    // 5. ISSUER and VIEWER get 403 on every team route, including "me"
    const viewerRes = await call(T, 'POST', '/admin/team', { name: 'Vik', email: 'vik@example.invalid', role: 'VIEWER', password: 'VikPass123456' });
    const issuerToken = tokenFor(riyaDoc);
    const viewerToken = jwt.sign({ id: viewerRes.data.admin.id }, env.JWT_SECRET);
    for (const tok of [issuerToken, viewerToken]) {
      assert.strictEqual((await call(tok, 'GET', '/admin/team')).status, 403);
      assert.strictEqual((await call(tok, 'POST', '/admin/team', base1)).status, 403);
      assert.strictEqual((await call(tok, 'PATCH', `/admin/team/${owner.id}`, { name: 'x' })).status, 403);
      assert.strictEqual((await call(tok, 'DELETE', `/admin/team/${owner.id}`)).status, 403);
      assert.strictEqual((await call(tok, 'PATCH', '/admin/team/me/credentials', { currentPassword: 'RiyaPass12345', newPassword: 'Another12345' })).status, 403);
    }
    assert.ok(await (await Admin.findById(owner.id)).comparePassword('OwnerPass123'), 'owner untouched by blocked attempts');

    // 6. Owner resets a member's password. Email, name and role are locked.
    for (const f of [{ email: 'x@example.invalid' }, { name: 'New' }, { role: 'SUPER_ADMIN' }]) {
      assert.strictEqual((await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, f)).status, 400, 'locked field');
    }
    const upd = await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, { password: 'NewRiyaPass99' });
    assert.strictEqual(upd.status, 200);
    assert.deepStrictEqual(upd.data.changed, ['password']);
    const riyaAfter = await Admin.findById(riyaDoc.id);
    assert.ok(await riyaAfter.comparePassword('NewRiyaPass99'));
    assert.ok(riyaAfter.passwordChangedAt);
    assert.strictEqual(riyaAfter.email, 'riya@example.invalid');
    assert.strictEqual(riyaAfter.role, 'ISSUER');
    assert.strictEqual((await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, {})).status, 400, 'no changes');
    assert.strictEqual((await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, { password: 'weak' })).status, 400);

    // 7. Old session of a member dies after the owner resets their password
    const oldTok = jwt.sign({ id: riyaDoc.id, iat: Math.floor(Date.now() / 1000) - 600 }, env.JWT_SECRET);
    assert.strictEqual((await call(oldTok, 'GET', '/auth/me')).status, 401);

    // 8. Deactivate blocks access at once; reactivate restores it
    const freshTok = tokenFor(riyaDoc);
    assert.strictEqual((await call(freshTok, 'GET', '/auth/me')).status, 200);
    assert.strictEqual((await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, { isActive: false })).status, 200);
    assert.strictEqual((await call(freshTok, 'GET', '/auth/me')).status, 401);
    assert.strictEqual((await call(T, 'PATCH', `/admin/team/${riyaDoc.id}`, { isActive: true })).status, 200);

    // 9. Owner cannot deactivate/remove self; last Super Admin protected
    assert.strictEqual((await call(T, 'PATCH', `/admin/team/${owner.id}`, { isActive: false })).status, 400);
    assert.strictEqual((await call(T, 'DELETE', `/admin/team/${owner.id}`)).status, 400);

    // 10. Second Super Admin: can be demoted/removed only while another remains
    const second = await call(T, 'POST', '/admin/team', { name: 'Co', email: 'co@example.invalid', role: 'SUPER_ADMIN', password: 'CoOwnerPass12' });
    assert.strictEqual(second.status, 201);
    const T2 = jwt.sign({ id: second.data.admin.id }, env.JWT_SECRET);
    assert.strictEqual((await call(T2, 'DELETE', `/admin/team/${owner.id}`)).status, 200, 'removable when another super admin remains');
    assert.strictEqual((await call(T2, 'DELETE', `/admin/team/${second.data.admin.id}`)).status, 400, 'cannot remove self / last');

    // 11. Remove a member
    assert.strictEqual((await call(T2, 'DELETE', `/admin/team/${riyaDoc.id}`)).status, 200);
    assert.strictEqual(await Admin.findById(riyaDoc.id), null);
    assert.strictEqual((await call(T2, 'DELETE', `/admin/team/${riyaDoc.id}`)).status, 404);
    assert.strictEqual((await call(T2, 'DELETE', '/admin/team/not-an-id')).status, 400);

    // 12. Own credentials: needs the current password, validates, keeps session
    assert.strictEqual((await call(T2, 'PATCH', '/admin/team/me/credentials', { newPassword: 'BrandNewPass12' })).status, 400);
    assert.strictEqual((await call(T2, 'PATCH', '/admin/team/me/credentials', { currentPassword: 'wrong-pass-1', newPassword: 'BrandNewPass12' })).status, 401);
    assert.strictEqual((await call(T2, 'PATCH', '/admin/team/me/credentials', { currentPassword: 'CoOwnerPass12', newPassword: 'weak' })).status, 400);
    assert.strictEqual((await call(T2, 'PATCH', '/admin/team/me/credentials', { currentPassword: 'CoOwnerPass12', newEmail: 'x@example.invalid' })).status, 400, 'own email locked');
    const own = await call(T2, 'PATCH', '/admin/team/me/credentials', { currentPassword: 'CoOwnerPass12', newPassword: 'BrandNewPass12' });
    assert.strictEqual(own.status, 200);
    assert.ok(own.data.token, 'fresh token returned');
    assert.strictEqual((await call(own.data.token, 'GET', '/auth/me')).status, 200, 'new session works');
    assert.strictEqual((await call(oldTokFor(second.data.admin.id), 'GET', '/auth/me')).status, 401, 'old session ends');
    function oldTokFor(id) { return jwt.sign({ id, iat: Math.floor(Date.now() / 1000) - 600 }, env.JWT_SECRET); }

    // 13. Real login works with the new credentials, fails with the old one
    const bad = await call(null, 'POST', '/auth/login', { email: 'co@example.invalid', password: 'CoOwnerPass12' });
    assert.strictEqual(bad.status, 401);
    const good = await call(null, 'POST', '/auth/login', { email: 'co@example.invalid', password: 'BrandNewPass12' });
    assert.strictEqual(good.status, 200);

    // 14. Audit trail written, with no secrets in it
    const logs = await AuditLog.find({ targetEntity: 'ADMIN', action: /^ADMIN_(CREATED|UPDATED|REMOVED|SELF_UPDATED)$/ });
    const actions = new Set(logs.map((l) => l.action));
    ['ADMIN_CREATED', 'ADMIN_UPDATED', 'ADMIN_REMOVED', 'ADMIN_SELF_UPDATED'].forEach((a) => assert.ok(actions.has(a), a));
    assert.ok(!JSON.stringify(logs).match(/Pass\d|Pass1/), 'no password text in audit log');

    console.log('✅ adminTeam.test.js passed');
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await mongoose.disconnect();
    await mongod.stop();
  }
})().catch((e) => { console.error('❌ adminTeam.test.js failed:', e); process.exit(1); });
