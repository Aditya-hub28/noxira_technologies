// Certificate date-range rule (Aditya, 5 Dec 2026): start = offer letter start
// date (cohort 1st/10th/20th), end = same day next month. Dates are required;
// no silent fallback to the programme record's creation date, and no more
// single-day "Conducted on <date>".
process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/models/Admin');
const Participant = require('../src/models/Participant');
const OfferLetter = require('../src/models/OfferLetter');
const { resolveCertificateDates, sameDayNextMonth } = require('../src/services/issuanceService');
const { certificateTimeline } = require('../src/services/pdfService');
const { isoDateIst } = require('../src/services/offerStartDate');
const certificateController = require('../src/controllers/certificateController');

function mockRes() {
  const r = { statusCode: 200, data: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (d) => { r.data = d; return r; };
  return r;
}

const noonIst = (d) => new Date(`${d}T12:00:00+05:30`);

(async () => {
  // 1) sameDayNextMonth: same day number in the next month, clamped
  assert.strictEqual(isoDateIst(sameDayNextMonth(noonIst('2026-12-10'))), '2027-01-10');
  assert.strictEqual(isoDateIst(sameDayNextMonth(noonIst('2026-12-01'))), '2027-01-01');
  assert.strictEqual(isoDateIst(sameDayNextMonth(noonIst('2026-12-20'))), '2027-01-20');
  assert.strictEqual(isoDateIst(sameDayNextMonth(noonIst('2026-01-31'))), '2026-02-28', 'clamps to last day of Feb');
  assert.strictEqual(isoDateIst(sameDayNextMonth(noonIst('2024-01-31'))), '2024-02-29', 'leap year');

  // 2) certificateTimeline always renders a range, never "Conducted on"
  assert.strictEqual(
    certificateTimeline(noonIst('2026-12-10'), noonIst('2027-01-10')),
    '10 December 2026 to 10 January 2027');
  assert.ok(!certificateTimeline(noonIst('2026-12-10'), noonIst('2027-01-10')).includes('Conducted'));

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const mk = (name, email) => Participant.create({
    fullName: name, email, programCode: 'TST', programTitle: 'Testing', batchId: 'B1', source: 'WEBSITE'
  });
  const mkOffer = (participantId, tag, startDate) => OfferLetter.create({
    offerLetterId: `OFR-T-${tag}`,
    applicationId: `NOX-T-${tag}`,
    applicationRef: new mongoose.Types.ObjectId(),
    participantId,
    templateId: new mongoose.Types.ObjectId(),
    templateVersion: 1,
    recipientSnapshot: { fullName: 'T', email: 't@example.com' },
    programSnapshot: { code: 'TST', title: 'Testing', startDate },
    pdfPath: '/tmp/x.pdf',
    pdfSha256: 'x',
    pdfSizeBytes: 1
  });

  // 3) no override dates: range comes from the offer letter start + next month
  {
    const p = await mk('With Offer', 'withoffer@example.com');
    await mkOffer(p._id, 'A', noonIst('2026-12-10'));
    const { startDate, endDate } = await resolveCertificateDates(p, null);
    assert.strictEqual(isoDateIst(startDate), '2026-12-10');
    assert.strictEqual(isoDateIst(endDate), '2027-01-10');
  }

  // 4) no override dates and no offer letter: hard error, never a silent default
  {
    const p = await mk('No Offer', 'noffer@example.com');
    await assert.rejects(
      () => resolveCertificateDates(p, null),
      /dates are required/);
  }

  // 5) admin-entered pair wins over the offer letter; both sides required
  {
    const p = await mk('Override', 'override@example.com');
    await mkOffer(p._id, 'B', noonIst('2026-12-10'));
    const { startDate, endDate } = await resolveCertificateDates(p, {
      startDate: '2026-12-01', endDate: '2027-01-01'
    });
    assert.strictEqual(isoDateIst(startDate), '2026-12-01');
    assert.strictEqual(isoDateIst(endDate), '2027-01-01');

    await assert.rejects(
      () => resolveCertificateDates(p, { startDate: '2026-12-01' }),
      /pair/);
  }

  // 6) same-day or inverted ranges are rejected (kills "Conducted on <one day>")
  {
    const p = await mk('Same Day', 'sameday@example.com');
    await assert.rejects(
      () => resolveCertificateDates(p, { startDate: '2026-12-10', endDate: '2026-12-10' }),
      /after the start/);
    await assert.rejects(
      () => resolveCertificateDates(p, { startDate: '2027-01-10', endDate: '2026-12-10' }),
      /after the start/);
  }

  // 7) suggestCertificateDates endpoint: common range when all agree
  {
    const p1 = await mk('S1', 's1@example.com');
    const p2 = await mk('S2', 's2@example.com');
    await mkOffer(p1._id, 'C', noonIst('2026-12-20'));
    await mkOffer(p2._id, 'D', noonIst('2026-12-20'));
    const res = mockRes();
    await certificateController.suggestCertificateDates(
      { query: { participantIds: `${p1._id},${p2._id}` } }, res, (e) => { throw e; });
    assert.deepStrictEqual(res.data.common, { startDate: '2026-12-20', endDate: '2027-01-20' });
  }

  await mongoose.disconnect();
  await mongod.stop();
  console.log('certificateDates.test.js: all 7 checks passed');
})().catch((err) => {
  console.error('certificateDates.test.js FAILED:', err);
  process.exit(1);
});
