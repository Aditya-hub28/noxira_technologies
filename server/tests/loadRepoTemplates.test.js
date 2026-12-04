process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');
const env = require('../src/config/env');
const { app } = require('../src/index');
const Admin = require('../src/models/Admin');
const OfferLetterTemplate = require('../src/models/OfferLetterTemplate');
const config = require('../src/config/approvedOfferTemplate');

(async () => {
  const mongod = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongod.getUri());
    await Promise.all([Admin.init(), OfferLetterTemplate.init()]);
    const sup = await Admin.create({ name: 'S', email: 's@example.invalid', passwordHash: 'x', role: 'SUPER_ADMIN', isActive: true });
    const iss = await Admin.create({ name: 'I', email: 'i@example.invalid', passwordHash: 'x', role: 'ISSUER', isActive: true });
    const tok = (a) => jwt.sign({ id: a.id }, env.JWT_SECRET);
    server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const url = `http://127.0.0.1:${server.address().port}/api/v1/admin/offer-templates/load-approved`;
    const post = (a) => fetch(url, { method: 'POST', headers: { authorization: `Bearer ${tok(a)}` } });

    assert.strictEqual((await fetch(url, { method: 'POST' })).status, 401);
    assert.strictEqual((await post(iss)).status, 403, 'Super Admin only');

    const first = await post(sup);
    const a = await first.json();
    assert.strictEqual(first.status, 201, JSON.stringify(a));
    assert.strictEqual(a.created, true);
    assert.strictEqual(a.template.isActive, false, 'never auto-activated');
    assert.strictEqual(a.template.pdfSha256, config.APPROVED_OFFER_SHA256);
    assert.strictEqual(a.template.fields.length, 7, 'seven field positions preloaded');

    const second = await post(sup);
    const b = await second.json();
    assert.strictEqual(second.status, 200); assert.strictEqual(b.created, false);
    assert.strictEqual(await OfferLetterTemplate.countDocuments({ pdfSha256: config.APPROVED_OFFER_SHA256 }), 1, 'no duplicate');
    assert.strictEqual(await OfferLetterTemplate.countDocuments({ isActive: true }), 0, 'nothing active');
    const lor = await fetch(url.replace('offer-templates/load-approved', 'lor-templates/builtin/preview'), { headers: { authorization: `Bearer ${tok(sup)}` } });
    assert.strictEqual(lor.status, 200); assert.strictEqual(lor.headers.get('content-type'), 'application/pdf');
    const lorBuf = Buffer.from(await lor.arrayBuffer());
    assert.strictEqual(lorBuf.slice(0, 5).toString(), '%PDF-'); assert(lorBuf.length > 20000, 'full built-in letter rendered');
    assert.strictEqual((await fetch(url.replace('offer-templates/load-approved', 'lor-templates/builtin/preview'))).status, 401);
    console.log('PASS: load approved offer template (Super Admin only, draft, 7 fields, idempotent)');
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await mongoose.disconnect(); await mongod.stop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
