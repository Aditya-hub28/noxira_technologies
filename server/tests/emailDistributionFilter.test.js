// Regression test: Email Distribution must not re-offer or re-queue a
// certificate whose cert+LOR email was already queued or sent.
process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/models/Admin');
const Participant = require('../src/models/Participant');
const Certificate = require('../src/models/Certificate');
const DeliveryJob = require('../src/models/DeliveryJob');
const { queueCertificateEmails } = require('../src/services/emailService');
const certificateController = require('../src/controllers/certificateController');
const distributionController = require('../src/controllers/distributionController');

function mockRes() {
  const r = { statusCode: 200, data: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (d) => { r.data = d; return r; };
  return r;
}

function mkCertFields(n, participantId, adminId) {
  return {
    certificateNumber: `NOX-2026-TST-000${n}`,
    publicVerificationToken: `tok-${n}`,
    completionAwardKey: `award-${n}`,
    participantId,
    programCode: 'TST',
    programTitle: 'Testing',
    batchId: 'B1',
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
  const p1 = await Participant.create({ fullName: 'Student 1', email: 's1@example.com', programCode: 'TST', programTitle: 'Testing', batchId: 'B1', source: 'WEBSITE' });
  const p2 = await Participant.create({ fullName: 'Student 2', email: 's2@example.com', programCode: 'TST', programTitle: 'Testing', batchId: 'B1', source: 'WEBSITE' });
  const certSent = await Certificate.create(mkCertFields(1, p1._id, adminId));
  const certFresh = await Certificate.create(mkCertFields(2, p2._id, adminId));

  // certSent already had its cert+LOR email accepted by the provider
  const sentJob = await DeliveryJob.create({
    certificateId: certSent._id,
    participantId: p1._id,
    recipientEmail: 's1@example.com',
    downloadToken: 'dl-1',
    downloadTokenExpiresAt: new Date(Date.now() + 72 * 3600e3),
    status: 'PROVIDER_ACCEPTED'
  });

  // 1) getCertificates without the filter still lists every ISSUED cert
  {
    const res = mockRes();
    await certificateController.getCertificates(
      { query: { status: 'ISSUED', limit: 200 } }, res, (e) => { throw e; });
    assert.strictEqual(res.data.total, 2, 'unfiltered list should show both issued certs');
  }

  // 2) emailStatus=unsent hides the already-sent certificate
  {
    const res = mockRes();
    await certificateController.getCertificates(
      { query: { status: 'ISSUED', limit: 200, emailStatus: 'unsent' } }, res, (e) => { throw e; });
    assert.strictEqual(res.data.total, 1, 'unsent filter should hide the already-sent cert');
    assert.strictEqual(String(res.data.certificates[0]._id), String(certFresh._id));
  }

  // 3) emailStatus with an unknown value is rejected
  {
    const res = mockRes();
    await certificateController.getCertificates(
      { query: { status: 'ISSUED', emailStatus: 'bogus' } }, res, (e) => { throw e; });
    assert.strictEqual(res.statusCode, 400);
  }

  // 4) queueCertificateEmails skips the cert with an existing job, queues only the fresh one
  {
    const { jobs, skipped } = await queueCertificateEmails([certSent._id, certFresh._id], adminId);
    assert.strictEqual(jobs.length, 1, 'only the fresh cert should get a job');
    assert.strictEqual(String(jobs[0].certificateId), String(certFresh._id));
    assert.strictEqual(jobs[0].status, 'QUEUED');
    assert.strictEqual(skipped.length, 1, 'the already-sent cert should be reported as skipped');
    assert.strictEqual(String(skipped[0].certificateId), String(certSent._id));
    assert.strictEqual(skipped[0].jobStatus, 'PROVIDER_ACCEPTED');

    // the original sent job is untouched and no duplicate job exists
    const after = await DeliveryJob.findById(sentJob._id);
    assert.strictEqual(after.status, 'PROVIDER_ACCEPTED');
    assert.strictEqual(await DeliveryJob.countDocuments({ certificateId: certSent._id }), 1);
  }

  // 5) queueBatch controller reports honest counts
  {
    const res = mockRes();
    const cert3 = await Certificate.create(mkCertFields(3, p1._id, adminId));
    await distributionController.queueBatch(
      { body: { certificateIds: [certSent._id, cert3._id] }, admin: { _id: adminId } },
      res, (e) => { throw e; });
    assert.strictEqual(res.data.success, true);
    assert.strictEqual(res.data.jobsCount, 1);
    assert.strictEqual(res.data.skippedCount, 1);
    assert.ok(res.data.message.includes('skipped'), 'message should mention skipped certs');
  }

  // let the background worker cycle triggered by queueBatch settle
  await new Promise((r) => setTimeout(r, 1000));

  await mongoose.disconnect();
  await mongod.stop();
  console.log('emailDistributionFilter.test.js: all 5 checks passed');
})().catch((err) => {
  console.error('emailDistributionFilter.test.js FAILED:', err);
  process.exit(1);
});
