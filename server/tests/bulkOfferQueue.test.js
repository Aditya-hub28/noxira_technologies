// Bulk offer-mail queue: idempotent, never re-sends, FAILED untouched by bulk.
process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/models/Admin');
const Participant = require('../src/models/Participant');
const Application = require('../src/models/Application');
const OfferLetter = require('../src/models/OfferLetter');
const OfferDeliveryJob = require('../src/models/OfferDeliveryJob');
const AuditLog = require('../src/models/AuditLog');
const ctrl = require('../src/controllers/adminApplicationController');

function mockRes() {
  const r = { statusCode: 200, data: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (d) => { r.data = d; return r; };
  return r;
}

const req = (body) => ({ body, admin: { _id: new mongoose.Types.ObjectId(), fullName: 'T', email: 't@x' } });

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const B = 'B1';
  const mk = async (n, offerState, offerDeliveryState) => {
    const p = await Participant.create({ fullName: `S${n}`, email: `s${n}@x.com`, programCode: 'T', programTitle: 'T', batchId: B, source: 'WEBSITE' });
    const app = await Application.create({
      applicationId: `NOX-APP-B${n}`, participantId: p._id, programCode: 'T', programTitle: 'T',
      batchId: B, status: 'APPROVED', offerState, offerDeliveryState
    });
    const letter = await OfferLetter.create({
      offerLetterId: `NOX-OL-${n}`, applicationRef: app._id, participantId: p._id,
      applicationId: `NOX-APP-B${n}`,
      recipientSnapshot: { fullName: `S${n}`, email: `s${n}@x.com`, phone: '' },
      programSnapshot: { code: 'T', title: 'T', batchId: B, startDate: new Date(), endDate: new Date(), feeLocked: 0 },
      templateId: new mongoose.Types.ObjectId(), templateName: 't', templateVersion: 1,
      pdfPath: `/tmp/ol-${n}.pdf`, pdfSha256: `sha-${n}`, pdfSizeBytes: 10,
      generationStatus: 'GENERATED', downloadToken: `tok-${n}`
    });
    app.offerLetterId = letter._id;
    await app.save();
    return { p, letter, app };
  };

  const m1 = await mk(1, 'GENERATED', 'NONE');               // eligible
  const m2 = await mk(2, 'GENERATED', 'NONE');               // eligible
  await mk(3, 'GENERATED', 'PROVIDER_ACCEPTED');             // already sent - must never be queued
  await mk(4, 'GENERATED', 'QUEUED');                        // generated, not yet sent - eligible
  await mk(5, 'GENERATED', 'FAILED');                        // failed - bulk must not touch
  await mk(6, 'GENERATED', 'DELIVERY_UNKNOWN');              // sent, unknown - never re-send
  await mk(7, 'NONE', 'NONE');                               // letter not generated - skip
  const otherBatch = await mk(8, 'GENERATED', 'NONE');       // different batch? fix batchId
  await Application.updateOne({ _id: otherBatch.app._id }, { batchId: 'B2' });

  // Existing job for m2 marked PROVIDER_ACCEPTED but app NONE (inconsistent) -> still skipped
  await OfferDeliveryJob.create({ offerLetterId: m2.letter._id, applicationId: m2.app.applicationId, recipientEmail: 's2@x.com', status: 'PROVIDER_ACCEPTED' });

  // First call
  let res = mockRes();
  await ctrl.bulkQueueOfferMail(req({ batchId: B }), res, (e) => { throw e; });
  assert.strictEqual(res.data.success, true);
  assert.strictEqual(res.data.queued, 2, 'NONE and generated-but-unsent QUEUED apps queued; B2 skipped: its job was already sent');
  assert.deepStrictEqual(res.data.applicationIds.sort(), ['NOX-APP-B1', 'NOX-APP-B4']);
  assert.strictEqual(res.data.skipped, 1);

  // Second call (double click / retry): nothing requeued
  res = mockRes();
  await ctrl.bulkQueueOfferMail(req({ batchId: B }), res, (e) => { throw e; });
  assert.strictEqual(res.data.queued, 0, 'idempotent: second call queues nothing');

  // State assertions
  const st = async (n) => (await Application.findOne({ applicationId: `NOX-APP-B${n}` }).lean()).offerDeliveryState;
  const SENT_STATES = ['QUEUED', 'PROCESSING', 'PROVIDER_ACCEPTED', 'SIMULATED', 'DELIVERY_UNKNOWN'];
  assert.ok(SENT_STATES.includes(await st(1)), 'm1 claimed (never NONE again)');
  assert.strictEqual(await st(2), 'NONE', 'm2 untouched: job already sent wins over app state');
  const j2 = await OfferDeliveryJob.findOne({ offerLetterId: m2.letter._id }).lean();
  assert.strictEqual(j2.status, 'PROVIDER_ACCEPTED', 'm2 job never requeued');
  assert.strictEqual(await st(3), 'PROVIDER_ACCEPTED');
  assert.ok(SENT_STATES.includes(await st(4)), 'm4 claimed (was generated-but-unsent)');
  assert.strictEqual(await st(5), 'FAILED', 'FAILED untouched by bulk');
  assert.strictEqual(await st(6), 'DELIVERY_UNKNOWN');
  assert.strictEqual(await st(7), 'NONE');
  assert.strictEqual((await Application.findOne({ applicationId: 'NOX-APP-B8' }).lean()).offerDeliveryState, 'NONE', 'other batch untouched');

  // Jobs: m1 got a QUEUED job; m2's sent job was flipped to QUEUED only after the atomic app claim
  const j1 = await OfferDeliveryJob.findOne({ offerLetterId: m1.letter._id }).lean();
  assert.ok(SENT_STATES.includes(j1.status));
  const jobs = await OfferDeliveryJob.countDocuments({ offerLetterId: m1.letter._id });
  assert.strictEqual(jobs, 1, 'no duplicate jobs');

  // Offer-mail monitor: one row per approved app, joined with delivery job
  {
    const res5 = mockRes();
    await ctrl.listOfferMail({ query: { batchId: B } }, res5, (e) => { throw e; });
    assert.strictEqual(res5.data.success, true);
    assert.strictEqual(res5.data.count, 7, 'all approved apps in batch B1');
    const row1 = res5.data.rows.find((r) => r.applicationId === 'NOX-APP-B1');
    assert.ok(row1.job, 'queued app has a delivery job row');
    assert.strictEqual(row1.email, 's1@x.com');
    const row5 = res5.data.rows.find((r) => r.applicationId === 'NOX-APP-B5');
    assert.strictEqual(row5.offerDeliveryState, 'FAILED');
    // batch filter excludes B2
    const res6 = mockRes();
    await ctrl.listOfferMail({ query: { batchId: 'B2' } }, res6, (e) => { throw e; });
    assert.strictEqual(res6.data.count, 1);
  }

  // Missing batchId -> 400
  res = mockRes();
  await ctrl.bulkQueueOfferMail(req({}), res, (e) => { throw e; });
  assert.strictEqual(res.statusCode, 400);

  console.log('bulkOfferQueue.test.js: all assertions passed');
  await mongoose.disconnect();
  await mongod.stop();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
