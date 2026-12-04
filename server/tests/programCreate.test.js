process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');
const env = require('../src/config/env');
const { app } = require('../src/index');
const Admin = require('../src/models/Admin');
const Program = require('../src/models/Program');
const { slugProgramCode } = require('../src/routes/adminProgramRoutes');

assert.strictEqual(slugProgramCode('Cybersecurity & Network Operations'), 'CYBERSECURITY-AND-NETWORK-OPERATIONS');
assert.strictEqual(slugProgramCode('  Applied AI  '), 'APPLIED-AI');
assert.strictEqual(slugProgramCode('!!!'), '');
assert(slugProgramCode('x'.repeat(80)).length <= 40);

(async () => {
  const mongod = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongod.getUri());
    await Promise.all([Admin.init(), Program.init()]);
    const admin = await Admin.create({ name: 'T', email: 'a@example.invalid', passwordHash: 'x', role: 'SUPER_ADMIN', isActive: true });
    const token = jwt.sign({ id: admin.id }, env.JWT_SECRET);
    server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/v1/admin/programs`;
    const call = async (path, method, body) => {
      const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, data: await res.json() };
    };
    const mk = (t) => call('', 'POST', { title: t, category: 'Business', description: '', durationWeeks: 4, feeInr: 149, seats: null, isActive: true });

    const a = await mk('Product Management');
    assert.strictEqual(a.status, 201, JSON.stringify(a.data));
    assert.strictEqual(a.data.program.code, 'PRODUCT-MANAGEMENT');
    assert.strictEqual(a.data.program.durationWeeks, 4); assert.strictEqual(a.data.program.feeInr, 149);
    assert.strictEqual(a.data.program.isActive, true);
    const b = await mk('Product Management');
    assert.strictEqual(b.data.program.code, 'PRODUCT-MANAGEMENT-2', 'duplicate title gets a unique code');
    assert.strictEqual((await mk('   ')).status, 400);
    assert.strictEqual((await mk('***')).status, 400);
    const c = await call('', 'POST', { code: 'ai-eng', title: 'Applied AI Engineering', durationWeeks: 4, feeInr: 149 });
    assert.strictEqual(c.data.program.code, 'AI-ENG', 'explicit catalogue code still works');
    assert.strictEqual((await call('', 'POST', { code: 'AI-ENG', title: 'Again' })).status, 409);

    // Editing from the simplified form must not wipe hidden fields (syllabus, dates).
    await Program.updateOne({ code: 'AI-ENG' }, { $set: { syllabus: ['M1'], tasks: ['T1'], learningMaterials: ['L1'], startDate: new Date('2026-12-10T12:00:00+05:30') } });
    const e = await call('/AI-ENG', 'PATCH', { title: 'Applied AI Engineering', category: 'AI & Data Science', description: 'x', durationWeeks: 4, feeInr: 149, seats: 40, isActive: true });
    assert.strictEqual(e.status, 200, JSON.stringify(e.data));
    const kept = await Program.findOne({ code: 'AI-ENG' }).lean();
    assert.deepStrictEqual(kept.syllabus, ['M1']); assert.deepStrictEqual(kept.tasks, ['T1']); assert.deepStrictEqual(kept.learningMaterials, ['L1']);
    assert(kept.startDate, 'start date kept'); assert.strictEqual(kept.seats, 40); assert.strictEqual(kept.code, 'AI-ENG');
    console.log('PASS: auto code from title (unique), catalogue codes still work, editing keeps hidden fields');
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await mongoose.disconnect(); await mongod.stop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
