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

    const bad = await call('', 'POST', { code: 'bad code!', title: 'Whatever' });
    assert.strictEqual(bad.status, 400); assert(/letters, numbers/.test(bad.data.message));
    assert.strictEqual((await call('', 'POST', { code: 'A', title: 'Whatever' })).status, 400, 'too short');
    assert.strictEqual((await call('', 'POST', { code: '-DEV', title: 'Whatever' })).status, 400, 'leading hyphen');
    const typed = await call('', 'POST', { code: 'dev-01', title: 'Typed Code Programme' });
    assert.strictEqual(typed.status, 201); assert.strictEqual(typed.data.program.code, 'DEV-01');
    assert.strictEqual((await call('', 'POST', { code: 'DEV-01', title: 'Other' })).status, 409, 'typed code must be unique');

    const newCat = await call('', 'POST', { title: 'Growth Hacking 101', category: '  marketing  ' });
    assert.strictEqual(newCat.status, 201); assert.strictEqual(newCat.data.program.category, 'marketing');
    const sameCat = await call('', 'POST', { title: 'SEO Basics', category: 'MARKETING' });
    assert.strictEqual(sameCat.data.program.category, 'marketing', 'reuses existing spelling');
    const builtIn = await call('', 'POST', { title: 'Logo Work', category: 'design' });
    assert.strictEqual(builtIn.data.program.category, 'Design');
    assert.strictEqual((await call('', 'POST', { title: 'Bad Cat', category: '<b>x</b>' })).status, 400);

    // Import all catalogue programmes: Super Admin only, idempotent, never touches existing codes.
    const { CATALOGUE_PROGRAMS } = require('../src/config/programsCatalogue');
    const issuer = await Admin.create({ name: 'I', email: 'i@example.invalid', passwordHash: 'x', role: 'ISSUER', isActive: true });
    const issuerRes = await fetch(base + '/import-catalogue', { method: 'POST', headers: { authorization: `Bearer ${jwt.sign({ id: issuer.id }, env.JWT_SECRET)}` } });
    assert.strictEqual(issuerRes.status, 403, 'only Super Admin may import');
    const mine = await Program.create({ code: CATALOGUE_PROGRAMS[0].code, title: 'My Own Title', category: 'Design', durationWeeks: 4, feeInr: 149, isActive: false });
    const preExisting = await Program.countDocuments({ code: { $in: CATALOGUE_PROGRAMS.map(c => c.code) } });
    const imp1 = await call('/import-catalogue', 'POST');
    assert.strictEqual(imp1.status, 200, JSON.stringify(imp1.data));
    assert.strictEqual(imp1.data.total, CATALOGUE_PROGRAMS.length); assert.strictEqual(imp1.data.skipped, preExisting);
    assert.strictEqual(imp1.data.created, CATALOGUE_PROGRAMS.length - preExisting);
    const keptMine = await Program.findOne({ code: mine.code });
    assert.strictEqual(keptMine.title, 'My Own Title'); assert.strictEqual(keptMine.isActive, false, 'existing programme untouched');
    const imp2 = await call('/import-catalogue', 'POST');
    assert.strictEqual(imp2.data.created, 0); assert.strictEqual(imp2.data.skipped, CATALOGUE_PROGRAMS.length);
    const sample = await Program.findOne({ code: CATALOGUE_PROGRAMS[1].code });
    assert.strictEqual(sample.durationWeeks, 4); assert.strictEqual(sample.feeInr, 149); assert.strictEqual(sample.isActive, true);

    // Editing from the simplified form must not wipe hidden fields (syllabus, dates).
    await Program.updateOne({ code: 'AI-ENG' }, { $set: { syllabus: ['M1'], tasks: ['T1'], learningMaterials: ['L1'], startDate: new Date('2026-12-10T12:00:00+05:30') } });
    const e = await call('/AI-ENG', 'PATCH', { title: 'Applied AI Engineering', category: 'AI & Data Science', description: 'x', durationWeeks: 4, feeInr: 149, seats: 40, isActive: true });
    assert.strictEqual(e.status, 200, JSON.stringify(e.data));
    const kept = await Program.findOne({ code: 'AI-ENG' }).lean();
    assert.deepStrictEqual(kept.syllabus, ['M1']); assert.deepStrictEqual(kept.tasks, ['T1']); assert.deepStrictEqual(kept.learningMaterials, ['L1']);
    assert(kept.startDate, 'start date kept'); assert.strictEqual(kept.seats, 40); assert.strictEqual(kept.code, 'AI-ENG');
    console.log('PASS: auto code from title (unique), catalogue codes still work, editing keeps hidden fields');

    // ---- Card images ----
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
    const dataUrl = 'data:image/png;base64,' + png.toString('base64');
    const pub = `http://127.0.0.1:${server.address().port}/api/v1/programs`;
    assert.strictEqual((await call('/AI-ENG/image', 'PUT', { image: 'data:image/gif;base64,AAAA' })).status, 400, 'non image type rejected');
    assert.strictEqual((await call('/AI-ENG/image', 'PUT', { image: 'data:image/png;base64,' + Buffer.from('not an image at all, just text').toString('base64') })).status, 400, 'bad signature rejected');
    assert.strictEqual((await call('/AI-ENG/image', 'PUT', { image: 'data:image/png;base64,' + Buffer.concat([png, Buffer.alloc(500 * 1024)]).toString('base64') })).status, 413, 'oversize rejected');
    assert.strictEqual((await call('/NOPE/image', 'PUT', { image: dataUrl })).status, 404);

    // Mongo backend (default)
    assert.strictEqual((await call('/AI-ENG/image', 'PUT', { image: dataUrl })).status, 200);
    let feed = await (await fetch(pub)).json();
    const withImg = feed.programs.find((p) => p.code === 'AI-ENG');
    assert(withImg.imageUrl && withImg.imageUrl.startsWith('/api/v1/programs/AI-ENG/image?v='), 'feed exposes imageUrl');
    assert(!('imageUpdatedAt' in withImg) && !('image' in withImg), 'raw fields not exposed');
    const got = await fetch(pub + '/AI-ENG/image');
    assert.strictEqual(got.status, 200); assert.strictEqual(got.headers.get('content-type'), 'image/png');
    assert.deepStrictEqual(Buffer.from(await got.arrayBuffer()), png);
    const other = feed.programs.find((p) => p.code === 'PRODUCT-MANAGEMENT');
    assert(!other.imageUrl, 'programmes without an image have no imageUrl (client uses code-based photo)');
    assert.strictEqual((await fetch(pub + '/PRODUCT-MANAGEMENT/image')).status, 404);
    const adminList = await call('', 'GET');
    assert(!JSON.stringify(adminList.data).includes('"data"'), 'admin list never carries image bytes');
    assert.strictEqual((await call('/AI-ENG/image', 'DELETE')).status, 200);
    assert.strictEqual((await fetch(pub + '/AI-ENG/image')).status, 404);

    // R2 backend (fake client): stored in the bucket, served through the API, old object removed on replace
    const r2 = require('../src/services/r2Client');
    const objects = new Map();
    r2.setR2ClientForTests({
      async send(cmd) {
        const n = cmd.constructor.name; const { Key, Body } = cmd.input;
        if (n === 'PutObjectCommand') { objects.set(Key, Buffer.from(Body)); return {}; }
        if (n === 'DeleteObjectCommand') { objects.delete(Key); return {}; }
        if (n === 'GetObjectCommand') { const b = objects.get(Key); const { Readable } = require('stream'); return { Body: Readable.from([b]), ContentLength: b.length }; }
        throw new Error('unexpected ' + n);
      }
    });
    env.STORAGE_BACKEND = 'r2';
    await call('/AI-ENG/image', 'PUT', { image: dataUrl });
    assert.strictEqual(objects.size, 1); assert([...objects.keys()][0].startsWith('programme-images/AI-ENG-'));
    const viaR2 = await fetch(pub + '/AI-ENG/image');
    assert.strictEqual(viaR2.status, 200); assert.deepStrictEqual(Buffer.from(await viaR2.arrayBuffer()), png);
    await new Promise((r) => setTimeout(r, 5));
    await call('/AI-ENG/image', 'PUT', { image: dataUrl });
    assert.strictEqual(objects.size, 1, 'replacing removes the previous R2 object');
    await call('/AI-ENG/image', 'DELETE');
    assert.strictEqual(objects.size, 0, 'delete removes the R2 object');
    assert.strictEqual((await fetch(pub + '/AI-ENG/image')).status, 404);
    env.STORAGE_BACKEND = 'local';
    console.log('PASS: card images (validation, Mongo and R2 backends, feed imageUrl, fallback, delete)');
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await mongoose.disconnect(); await mongod.stop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
