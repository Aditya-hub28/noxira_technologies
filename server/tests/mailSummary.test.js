process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { PDFDocument } = require('pdf-lib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const DeliveryJob = require('../src/models/DeliveryJob');
const OfferDeliveryJob = require('../src/models/OfferDeliveryJob');
const Application = require('../src/models/Application');
const OfferLetter = require('../src/models/OfferLetter');
const Participant = require('../src/models/Participant');
const MailSummaryRun = require('../src/models/MailSummaryRun');
const Certificate = require('../src/models/Certificate');
const emailService = require('../src/services/emailService');
const svc = require('../src/services/mailSummaryService');

async function pdfFile(dir, name, pages) {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  const p = path.join(dir, name);
  fs.writeFileSync(p, await d.save());
  return p;
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailsum-'));
  const sent = [];
  emailService.setTransporter({ sendMail: async (m) => { sent.push(m); return { messageId: `t-${sent.length}` }; } });

  const now = new Date();
  const t1 = new Date(now.getTime() - 3 * 3600e3);
  const t2 = new Date(now.getTime() - 2 * 3600e3);
  const t3 = new Date(now.getTime() - 1 * 3600e3);

  const mk = (n) => Participant.create({ fullName: n, email: `${n.toLowerCase()}@example.com`, programCode: 'FS-DEV', programTitle: 'FSD', batchId: 'B1', source: 'WEBSITE' });
  const a = await mk('Asha'); const b = await mk('Bina'); const c = await mk('Chetan');

  // offer letter (earliest), certificate, failed offer
  const offerPdf = await pdfFile(dir, 'offer.pdf', 1);
  const certPdf = await pdfFile(dir, 'cert.pdf', 2);
  const offerId = new mongoose.Types.ObjectId();
  await OfferLetter.collection.insertOne({ _id: offerId, pdfPath: offerPdf });
  const offerId2 = new mongoose.Types.ObjectId();
  await Application.collection.insertMany([
    { applicationId: 'NOX-1', participantId: a._id },
    { applicationId: 'NOX-2', participantId: c._id }
  ]);
  await OfferDeliveryJob.collection.insertMany([
    { offerLetterId: offerId, applicationId: 'NOX-1', recipientEmail: 'asha@example.com', status: 'PROVIDER_ACCEPTED', lastAttemptAt: t1 },
    { offerLetterId: offerId2, applicationId: 'NOX-2', recipientEmail: 'chetan@example.com', status: 'FAILED', lastAttemptAt: t3, lastError: 'boom' }
  ]);
  const certId = new mongoose.Types.ObjectId();
  await Certificate.collection.insertOne({ _id: certId, certificateNumber: 'NOX-C-1', programTitle: 'FSD', fileStorage: { diskPath: certPdf } });
  await DeliveryJob.collection.insertOne({ certificateId: certId, participantId: b._id, recipientEmail: 'bina@example.com', downloadToken: 'tok1', downloadTokenExpiresAt: new Date(), status: 'PROVIDER_ACCEPTED', lastAttemptAt: t2 });

  // 1) summary: one email, ordered, PDF merged (1 + 2 = 3 pages)
  const r = await svc.sendDailySummary({ now, to: 'owner@example.com' });
  assert.strictEqual(r.sent, true);
  assert.strictEqual(r.emails, 1);
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0].subject.includes('3 mails (2 sent, 1 failed)'));
  assert.ok(sent[0].text.indexOf('Asha') < sent[0].text.indexOf('Bina'));
  const pdfAtt = sent[0].attachments.find((x) => x.filename.endsWith('.pdf'));
  const merged = await PDFDocument.load(pdfAtt.content);
  assert.strictEqual(merged.getPageCount(), 3);
  assert.ok(sent[0].attachments.some((x) => x.filename.endsWith('.csv')));
  assert.ok(sent[0].html.includes('boom'));

  // 2) next run with nothing new sends nothing
  const r2 = await svc.sendDailySummary({ now: new Date(now.getTime() + 1000), to: 'owner@example.com' });
  assert.strictEqual(r2.skipped, 'no-mails');
  assert.strictEqual(sent.length, 1);

  // 3) disabled when recipient empty
  assert.strictEqual((await svc.sendDailySummary({ to: '' })).skipped, 'disabled');

  // 4) split into parts when size cap is small
  const entries = await svc.collectEntries(new Date(now.getTime() - 5 * 3600e3), new Date(now.getTime() + 1000));
  const split = await svc.buildMergedPdfParts(entries, fs.statSync(offerPdf).size + 10);
  assert.strictEqual(split.parts.length, 2);
  assert.strictEqual(split.parts[0].count + split.parts[1].count, 2);

  await mongoose.disconnect();
  await mongod.stop();
  console.log('mailSummary tests passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
