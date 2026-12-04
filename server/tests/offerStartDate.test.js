process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { PDFDocument } = require('pdf-lib');
const sd = require('../src/services/offerStartDate');
const config = require('../src/config/approvedOfferTemplate');
const env = require('../src/config/env');
const { app } = require('../src/index');
const Admin = require('../src/models/Admin');
const Program = require('../src/models/Program');
const Participant = require('../src/models/Participant');
const Application = require('../src/models/Application');
const OfferLetterTemplate = require('../src/models/OfferLetterTemplate');
const { generateOfferForApplication } = require('../src/services/offerService');

const at = (iso) => new Date(`${iso}T09:00:00+05:30`);
const day = (d) => sd.isoDateIst(d);

// ---- pure rules ----
assert.strictEqual(day(sd.nextCohortStart(at('2026-12-04'))), '2026-12-10');
assert.strictEqual(day(sd.nextCohortStart(at('2026-12-10'))), '2026-12-10', 'today counts');
assert.strictEqual(day(sd.nextCohortStart(at('2026-12-11'))), '2026-12-20');
assert.strictEqual(day(sd.nextCohortStart(at('2026-12-21'))), '2027-01-01', 'rolls into next year');
assert.strictEqual(day(sd.nextCohortStart(at('2026-01-01'))), '2026-01-01');
assert.strictEqual(day(sd.nextCohortStart(new Date('2026-12-09T20:00:00Z'))), '2026-12-10', 'uses the IST day (01:30 IST on 10 Dec)');
assert.strictEqual(day(sd.endFor(sd.parseStartDate('2026-12-10'))), '2027-01-07', 'end = start + 4 weeks');
assert.strictEqual(day(sd.endFor(sd.parseStartDate('2027-12-20'))), '2028-01-17');
for (const bad of ['', '2026-02-30', '2026-13-01', '2026-00-10', '10-12-2026', '2026-12-32', 'abc', null, undefined, 20261210, '2019-12-10', '2101-01-01']) {
  assert.strictEqual(sd.parseStartDate(bad), null, `rejects ${String(bad)}`);
}
for (const ok of ['2026-12-01', '2026-12-10', '2026-12-20', '2026-12-07', '2027-02-28', '2028-02-29', '2026-01-31']) {
  assert(sd.parseStartDate(ok), `accepts ${ok}`);
}
assert.strictEqual(day(sd.parseStartDate('2026-12-07')), '2026-12-07', 'any day, not only 1/10/20');
let r = sd.resolveOfferDates(null, at('2026-12-04'));
assert.strictEqual(r.source, 'default'); assert.strictEqual(day(r.startDate), '2026-12-10');
r = sd.resolveOfferDates(sd.parseStartDate('2027-03-15'), at('2026-12-04'));
assert.strictEqual(r.source, 'selected'); assert.strictEqual(day(r.startDate), '2027-03-15'); assert.strictEqual(day(r.endDate), '2027-04-12');
assert.doesNotThrow(() => config.validateApprovedOfferProgram({ pdfSha256: config.APPROVED_OFFER_SHA256 }, { durationWeeks: 4 }), 'programme row needs no start date');
assert.throws(() => config.validateApprovedOfferProgram({ pdfSha256: config.APPROVED_OFFER_SHA256 }, { durationWeeks: 12 }), /4 weeks/);
console.log('PASS: cohort default, 4-week end, strict date parsing, no programme start date needed');

(async () => {
  const mongod = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongod.getUri());
    await Promise.all([Admin.init(), Program.init(), Participant.init(), Application.init(), OfferLetterTemplate.init()]);
    const admin = await Admin.create({ name: 'Isolated Test Admin', email: 'admin@example.invalid', passwordHash: 'not-a-live-login', role: 'SUPER_ADMIN', isActive: true });
    const token = jwt.sign({ id: admin.id }, env.JWT_SECRET);
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/v1/admin/offer-templates`;
    const call = async (suffix, options = {}) => {
      const res = await fetch(base + suffix, { ...options, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...options.headers } });
      return { status: res.status, data: await res.json() };
    };
    const put = (date) => call('/start-date', { method: 'PUT', body: JSON.stringify({ date }) });

    const unauth = await fetch(base + '/start-date');
    assert.strictEqual(unauth.status, 401, 'start-date endpoint needs admin login');

    let g = await call('/start-date');
    assert.strictEqual(g.status, 200);
    assert.strictEqual(g.data.source, 'default');
    assert.strictEqual(g.data.startDate, g.data.defaultStartDate);
    assert(['01', '10', '20'].includes(g.data.startDate.slice(8)), 'default is a 1st/10th/20th');

    assert.strictEqual((await put('2026-02-31')).status, 400);
    assert.strictEqual((await put('banana')).status, 400);
    const saved = await put('2027-03-15');
    assert.strictEqual(saved.status, 200, JSON.stringify(saved.data));
    assert.strictEqual(saved.data.startDate, '2027-03-15'); assert.strictEqual(saved.data.endDate, '2027-04-12'); assert.strictEqual(saved.data.source, 'selected');
    g = await call('/start-date');
    assert.strictEqual(g.data.startDate, '2027-03-15');
    console.log('PASS: start-date endpoints validate, save any date with year, report end date');

    // Offer generation: programme row has NO start date and a conflicting per-programme date.
    const pdfBytes = Buffer.from(await (await PDFDocument.create()).save());
    const form = new FormData(); form.append('templatePdf', new Blob([pdfBytes], { type: 'application/pdf' }), 'blank.pdf');
    const up = await fetch(base + '/upload', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    const upData = await up.json();
    assert.strictEqual(up.status, 201, JSON.stringify(upData));
    await OfferLetterTemplate.updateOne({ _id: upData.template._id }, { $set: { isActive: true } });

    await Program.create({ code: 'NOSTART', title: 'No Start Programme', durationWeeks: 4, isActive: true, startDate: new Date('2026-09-01T12:00:00+05:30'), endDate: new Date('2026-09-29T12:00:00+05:30') });
    const mk = async (n) => {
      const p = await Participant.create({ fullName: `Person ${n}`, normalizedName: `person ${n}`, email: `p${n}@example.invalid`, normalizedEmail: `p${n}@example.invalid`, programCode: 'NOSTART', programTitle: 'No Start Programme', batchId: 'T', source: 'WEBSITE' });
      return Application.create({ applicationId: `NOX-T${n}`, participantId: p._id, programCode: 'NOSTART', programTitle: 'No Start Programme', batchId: 'T', status: 'APPROVED' });
    };
    await mk(1);
    const o1 = await generateOfferForApplication('NOX-T1');
    assert.strictEqual(o1.offerLetter.generationStatus, 'GENERATED');
    assert.strictEqual(day(o1.offerLetter.programSnapshot.startDate), '2027-03-15', 'picked date overrides the programme row');
    assert.strictEqual(day(o1.offerLetter.programSnapshot.endDate), '2027-04-12', 'end = start + 4 weeks');

    await put(null);
    await mk(2);
    const o2 = await generateOfferForApplication('NOX-T2');
    assert.strictEqual(day(o2.offerLetter.programSnapshot.startDate), sd.isoDateIst(sd.nextCohortStart()), 'unset = nearest upcoming 1/10/20');
    console.log('PASS: generated offers use the picked date (overrides programme date), end +4 weeks, default when unset');
    console.log('ALL OFFER START DATE CHECKS PASSED');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect(); await mongod.stop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
