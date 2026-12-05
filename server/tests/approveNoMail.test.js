// Approve (single and batch) generates the offer letter but must NEVER send
// the offer email inline. Mail goes out only via the Offer Mail Distribution
// bulk queue (or an explicit per-row resend).
process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/models/Admin');
const Participant = require('../src/models/Participant');
const Application = require('../src/models/Application');
const OfferLetter = require('../src/models/OfferLetter');
const OfferDeliveryJob = require('../src/models/OfferDeliveryJob');
const offerService = require('../src/services/offerService');
const ctrl = require('../src/controllers/adminApplicationController');

function mockRes() {
  const r = { statusCode: 200, data: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (d) => { r.data = d; return r; };
  return r;
}
const admin = { _id: new mongoose.Types.ObjectId(), fullName: 'T', email: 't@x' };

// Spy: records every inline/queued mail-send attempt
const sentCalls = [];
const realProcess = offerService.processOfferDeliveryJob;
offerService.processOfferDeliveryJob = async (jobId) => { sentCalls.push(String(jobId)); return { success: true, simulated: true }; };

// Stub generation: mirrors the real shape (letter + QUEUED unsent job) without PDF work
const realGenerate = offerService.generateOfferForApplication;
offerService.generateOfferForApplication = async (applicationId) => {
  const app = await Application.findOne({ applicationId });
  const letter = await OfferLetter.create({
    offerLetterId: `NOX-OL-${applicationId}`, applicationRef: app._id, participantId: app.participantId,
    applicationId,
    recipientSnapshot: { fullName: 'S', email: 's@x.com', phone: '' },
    programSnapshot: { code: 'T', title: 'T', batchId: app.batchId, startDate: new Date(), endDate: new Date(), feeLocked: 0 },
    templateId: new mongoose.Types.ObjectId(), templateName: 't', templateVersion: 1,
    pdfPath: `/tmp/${applicationId}.pdf`, pdfSha256: `sha-${applicationId}`, pdfSizeBytes: 10,
    generationStatus: 'GENERATED', downloadToken: `tok-${applicationId}`
  });
  const job = await OfferDeliveryJob.create({
    offerLetterId: letter._id, applicationId, recipientEmail: 's@x.com', status: 'QUEUED'
  });
  app.offerLetterId = letter._id;
  app.offerState = 'GENERATED';
  app.offerDeliveryState = 'QUEUED';
  await app.save();
  return { offerLetter: letter, deliveryJob: job, created: true, isSample: false };
};

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const mk = async (n) => {
    const p = await Participant.create({ fullName: `S${n}`, email: `s${n}@x.com`, programCode: 'T', programTitle: 'T', batchId: 'B1', source: 'WEBSITE' });
    return Application.create({ applicationId: `NOX-APP-N${n}`, participantId: p._id, programCode: 'T', programTitle: 'T', batchId: 'B1', status: 'UNDER_REVIEW' });
  };

  // 1) Single Approve: letter generated, NO mail processed
  const a1 = await mk(1);
  let res = mockRes();
  await ctrl.updateApplicationStatus(
    { params: { id: a1.applicationId }, body: { status: 'APPROVED' }, admin },
    res, (e) => { throw e; }
  );
  assert.strictEqual(res.data.success, true);
  assert.strictEqual(sentCalls.length, 0, 'single approve must not process the delivery job');
  let fresh = await Application.findById(a1._id).lean();
  assert.strictEqual(fresh.offerState, 'GENERATED', 'letter generated on approve');
  assert.strictEqual(fresh.offerDeliveryState, 'QUEUED', 'mail queued but NOT sent');
  const job1 = await OfferDeliveryJob.findOne({ applicationId: a1.applicationId }).lean();
  assert.strictEqual(job1.status, 'QUEUED');
  assert.strictEqual(job1.attempts, 0, 'no send attempt on approve');

  // 2) Batch Approve: same guarantee
  const a2 = await mk(2);
  const a3 = await mk(3);
  res = mockRes();
  await ctrl.batchReviewApplications(
    { body: { applicationIds: [a2.applicationId, a3.applicationId], action: 'APPROVE' }, admin },
    res, (e) => { throw e; }
  );
  assert.strictEqual(res.data.summary.succeeded, 2);
  assert.strictEqual(sentCalls.length, 0, 'batch approve must not process delivery jobs');
  fresh = await Application.findById(a2._id).lean();
  assert.strictEqual(fresh.offerState, 'GENERATED');
  assert.strictEqual(fresh.offerDeliveryState, 'QUEUED');

  // 3) Bulk queue is the only mail path: it DOES process the jobs
  res = mockRes();
  await ctrl.bulkQueueOfferMail({ body: { batchId: 'B1' }, admin }, res, (e) => { throw e; });
  assert.strictEqual(res.data.queued, 3, 'all three approved, unsent offers queued');
  await new Promise((r) => setTimeout(r, 300)); // setImmediate processing
  assert.strictEqual(sentCalls.length, 3, 'bulk queue processes each delivery job');

  offerService.processOfferDeliveryJob = realProcess;
  offerService.generateOfferForApplication = realGenerate;

  console.log('approveNoMail.test.js: all assertions passed');
  await mongoose.disconnect();
  await mongod.stop();
  process.exit(0);
})().catch(async (e) => {
  offerService.processOfferDeliveryJob = realProcess;
  offerService.generateOfferForApplication = realGenerate;
  console.error(e);
  process.exit(1);
});
