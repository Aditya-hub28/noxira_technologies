// Batch summary endpoint + batchId scoping for the batch-first admin screens:
// GET /admin/batches aggregate, submissions/certificates/distribution jobs
// filtered by batch.
process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/models/Admin');
const Participant = require('../src/models/Participant');
const Application = require('../src/models/Application');
const Submission = require('../src/models/Submission');
const Certificate = require('../src/models/Certificate');
const DeliveryJob = require('../src/models/DeliveryJob');
const adminBatchController = require('../src/controllers/adminBatchController');
const form2ImportController = require('../src/controllers/form2ImportController');
const certificateController = require('../src/controllers/certificateController');
const distributionController = require('../src/controllers/distributionController');

function mockRes() {
  const r = { statusCode: 200, data: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (d) => { r.data = d; return r; };
  return r;
}

function mkCertFields(n, participantId, adminId, batchId) {
  return {
    certificateNumber: `NOX-2026-TST-000${n}`,
    publicVerificationToken: `tok-${n}`,
    completionAwardKey: `award-${n}`,
    participantId,
    programCode: 'TST',
    programTitle: 'Testing',
    batchId,
    renderedSnapshot: {
      recipientName: `Student ${n}`,
      programTitle: 'Testing',
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-12-01'),
      issueDate: new Date(),
      authorizedSignatoryName: 'Signatory',
      authorizedSignatoryTitle: 'CEO'
    },
    status: 'ISSUED',
    approvedBy: adminId
  };
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const adminId = new mongoose.Types.ObjectId();
  const importBatchId = new mongoose.Types.ObjectId();

  // Two batches: B1 has 2 approved + 1 pending application, B2 has 1 approved.
  const mkParticipant = (n, batchId) => Participant.create({
    fullName: `Student ${n}`, email: `s${n}@example.com`,
    programCode: 'TST', programTitle: 'Testing', batchId, source: 'WEBSITE'
  });
  const p1 = await mkParticipant(1, 'B1');
  const p2 = await mkParticipant(2, 'B1');
  const p3 = await mkParticipant(3, 'B1');
  const p4 = await mkParticipant(4, 'B2');

  const mkApp = (n, participant, batchId, status) => Application.create({
    applicationId: `NOX-APP-T${n}`,
    participantId: participant._id,
    programCode: 'TST', programTitle: 'Testing',
    batchId, status
  });
  const a1 = await mkApp(1, p1, 'B1', 'APPROVED');
  await Application.updateOne({ _id: a1._id }, { offerState: 'GENERATED' });
  await mkApp(2, p2, 'B1', 'APPROVED');
  await mkApp(3, p3, 'B1', 'UNDER_REVIEW');
  const a4 = await mkApp(4, p4, 'B2', 'APPROVED');

  // Submissions matched to applications in both batches (one unpaid in B1).
  const mkSub = (n, app, utr, paymentState) => Submission.create({
    submissionId: `SUB-T${n}`,
    email: `s${n}@example.com`,
    programCode: 'TST',
    name: `Student ${n}`,
    matchState: 'MATCHED',
    applicationId: app._id,
    projectLink: 'https://github.com/example/x',
    transactionId: utr,
    paymentState,
    importBatchId
  });
  await mkSub(1, a1, 'UTR1', 'VERIFIED');
  await mkSub(2, a1, 'UTR2', 'UNVERIFIED');
  await mkSub(3, a4, 'UTR3', 'UNVERIFIED');

  // Certificates: one issued+unsent in B1, one issued+sent in B2.
  const certB1 = await Certificate.create(mkCertFields(1, p1._id, adminId, 'B1'));
  const certB2 = await Certificate.create(mkCertFields(2, p4._id, adminId, 'B2'));
  await DeliveryJob.create({
    certificateId: certB2._id,
    participantId: p4._id,
    recipientEmail: 's4@example.com',
    downloadToken: 'dl-b2',
    downloadTokenExpiresAt: new Date(Date.now() + 72 * 3600e3),
    status: 'PROVIDER_ACCEPTED'
  });

  // 1) Batch aggregate
  {
    const res = mockRes();
    await adminBatchController.listBatches({ query: {} }, res, (e) => { throw e; });
    assert.strictEqual(res.data.success, true);
    const byId = Object.fromEntries(res.data.batches.map((b) => [b.batchId, b]));
    assert.strictEqual(res.data.count, 2, 'two batches');
    assert.strictEqual(byId.B1.applications, 3);
    assert.strictEqual(byId.B1.awaitingDecision, 1);
    assert.strictEqual(byId.B1.approved, 2);
    assert.strictEqual(byId.B1.offersGenerated, 1, 'one approved app with GENERATED offer');
    assert.strictEqual(byId.B2.offersGenerated, 0);
    assert.strictEqual(byId.B1.paymentsAwaitingVerification, 1, 'one unpaid submission in B1');
    assert.strictEqual(byId.B1.certificatesAwaitingEmail, 1, 'B1 cert has no delivery job');
    assert.strictEqual(byId.B2.certificatesAwaitingEmail, 0, 'B2 cert already has a delivery job');
  }

  // 2) getSubmissions?batchId returns only that batch's submissions
  {
    const res = mockRes();
    await form2ImportController.getSubmissions({ query: { batchId: 'B1' } }, res, (e) => { throw e; });
    assert.strictEqual(res.data.count, 2, 'B1 has two submissions');
    assert.ok(res.data.submissions.every((s) => s.applicationId && s.applicationId.batchId === 'B1'));

    const res2 = mockRes();
    await form2ImportController.getSubmissions({ query: {} }, res2, (e) => { throw e; });
    assert.strictEqual(res2.data.count, 3, 'unfiltered keeps all submissions');
  }

  // 3) getCertificates?batchId
  {
    const res = mockRes();
    await certificateController.getCertificates({ query: { batchId: 'B1', limit: 50 } }, res, (e) => { throw e; });
    assert.strictEqual(res.data.total, 1, 'one certificate in B1');
    assert.strictEqual(res.data.certificates[0].certificateNumber, 'NOX-2026-TST-0001');
  }

  // 4) listJobs?batchId
  {
    const res = mockRes();
    await distributionController.listJobs({ query: { batchId: 'B2' } }, res, (e) => { throw e; });
    assert.strictEqual(res.data.total, 1, 'one delivery job in B2');
    const res2 = mockRes();
    await distributionController.listJobs({ query: { batchId: 'B1' } }, res2, (e) => { throw e; });
    assert.strictEqual(res2.data.total, 0, 'no delivery jobs in B1');
  }

  // Manual batch creation + empty batches in the aggregate
  {
    const Batch = require('../src/models/Batch');
    const res = mockRes();
    const req = { body: { batchId: 'batch-2027-q1', startDate: '2026-12-05', note: '' }, admin: { _id: adminId } };
    await adminBatchController.createBatch(req, res, (e) => { throw e; });
    assert.strictEqual(res.statusCode, 201);
    const b = res.data.batch;
    assert.strictEqual(b.batchId, 'BATCH-2027-Q1', 'uppercased');
    assert.strictEqual(new Date(b.endDate).getTime() - new Date(b.startDate).getTime(), 2678400000, 'end = same day next month (Dec 5 -> Jan 5)');

    // Duplicate rejected
    const res2 = mockRes();
    await adminBatchController.createBatch({ body: { batchId: 'BATCH-2027-Q1', startDate: '2026-12-05' }, admin: { _id: adminId } }, res2, (e) => { throw e; });
    assert.strictEqual(res2.statusCode, 409);

    // Invalid id rejected
    const res3 = mockRes();
    await adminBatchController.createBatch({ body: { batchId: '!!', startDate: '2026-12-05' }, admin: { _id: adminId } }, res3, (e) => { throw e; });
    assert.strictEqual(res3.statusCode, 400);

    // Aggregate now includes the empty created batch, and existing batches are untouched
    const res4 = mockRes();
    await adminBatchController.listBatches({ query: {} }, res4, (e) => { throw e; });
    const byId = Object.fromEntries(res4.data.batches.map((x) => [x.batchId, x]));
    assert.ok(byId['BATCH-2027-Q1'], 'empty created batch appears');
    assert.strictEqual(byId['BATCH-2027-Q1'].applications, 0);
    assert.strictEqual(byId.B1.applications, 3, 'existing batch untouched');
    assert.ok(byId['BATCH-2027-Q1'].startDate, 'dates carried');
  }

  await mongoose.disconnect();
  await mongod.stop();
  console.log('adminBatches.test.js: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
