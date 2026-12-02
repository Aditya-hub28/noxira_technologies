process.env.NODE_ENV = 'test';
const assert = require('assert');
const fs = require('fs');
const { Readable } = require('stream');
const { PDFDocument } = require('pdf-lib');
const env = require('../src/config/env');
const r2 = require('../src/services/r2Client');
const storage = require('../src/services/storageService');
const { generateCertificatePdf } = require('../src/services/pdfService');
const offerPdfService = require('../src/services/offerPdfService');

// Fake S3-compatible client keyed by command class name.
const objects = new Map();
const putContentTypes = new Map();
r2.setR2ClientForTests({
  async send(cmd) {
    const name = cmd.constructor.name;
    const { Key, Body, ContentType } = cmd.input;
    if (name === 'PutObjectCommand') { objects.set(Key, Buffer.from(Body)); putContentTypes.set(Key, ContentType); return {}; }
    if (name === 'DeleteObjectCommand') { objects.delete(Key); return {}; }
    if (name === 'HeadObjectCommand') {
      if (!objects.has(Key)) { const e = new Error('nf'); e.name = 'NotFound'; e.$metadata = { httpStatusCode: 404 }; throw e; }
      return { ContentLength: objects.get(Key).length };
    }
    if (name === 'GetObjectCommand') {
      if (!objects.has(Key)) { const e = new Error('nk'); e.name = 'NoSuchKey'; throw e; }
      const b = objects.get(Key);
      return { Body: Readable.from([b]), ContentLength: b.length };
    }
    throw new Error('unexpected ' + name);
  }
});

// 1x1 transparent PNG
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

async function makeTinyPdf() {
  const doc = await PDFDocument.create();
  doc.addPage([595.28, 841.89]);
  return Buffer.from(await doc.save());
}

(async () => {
  env.STORAGE_BACKEND = 'r2';
  env.R2.BUCKET = 'b';

  // --- Offer template PDF upload goes to R2 ---
  const tplPdf = await makeTinyPdf();
  const savedTpl = await storage.saveOfferTemplateFile(tplPdf, 'my offer template.pdf');
  assert.strictEqual(savedTpl.diskPath, 'r2://offer_templates/my_offer_template.pdf');
  assert.strictEqual(String(savedTpl), savedTpl.diskPath);
  assert.ok((await storage.readStoredFile(savedTpl.diskPath)).equals(tplPdf));
  assert.strictEqual(putContentTypes.get('offer_templates/my_offer_template.pdf'), 'application/pdf');

  // renderOfferPdf resolves an r2:// pdfStoragePath on a template document
  const rendered = await offerPdfService.renderOfferPdf(
    { fields: [], pdfStoragePath: savedTpl.diskPath },
    { studentName: 'Test', applicationId: 'NOX-T-1' },
    { isSample: true, isWatermarked: true }
  );
  assert.ok(rendered.length > 100 && rendered.slice(0, 5).toString() === '%PDF-');

  // renderOfferPdf also resolves a bare r2:// string
  const rendered2 = await offerPdfService.renderOfferPdf(savedTpl.diskPath, [], {}, { isSample: true, isWatermarked: true });
  assert.ok(rendered2.slice(0, 5).toString() === '%PDF-');

  // --- Certificate background image upload goes to R2 ---
  const bgRef = await storage.saveTemplateImageFile(PNG_1PX, 'template_bg_test.png');
  assert.strictEqual(bgRef, 'r2://templates/template_bg_test.png');
  assert.strictEqual(putContentTypes.get('templates/template_bg_test.png'), 'image/png');
  assert.ok((await storage.readStoredFile(bgRef)).equals(PNG_1PX));

  // generateCertificatePdf uses an r2:// background reference
  const certPdf = await generateCertificatePdf({
    recipientName: 'Test User',
    programTitle: 'Test Program',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-02-01'),
    issueDate: new Date('2026-02-02'),
    certificateNumber: 'NOX-2026-TST-0001',
    publicVerificationToken: 'abcdef1234567890',
    backgroundImagePath: bgRef
  });
  assert.ok(certPdf.length > 100 && certPdf.slice(0, 5).toString() === '%PDF-');

  // A missing r2 background falls back to the approved NOXIRA template instead of crashing
  const fallbackPdf = await generateCertificatePdf({
    recipientName: 'Test User',
    programTitle: 'Test Program',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-02-01'),
    issueDate: new Date('2026-02-02'),
    certificateNumber: 'NOX-2026-TST-0002',
    publicVerificationToken: 'abcdef1234567890',
    backgroundImagePath: 'r2://templates/does_not_exist.png'
  });
  assert.ok(fallbackPdf.length > 100 && fallbackPdf.slice(0, 5).toString() === '%PDF-');

  // deleteStoredFile removes R2 objects (background re-upload / reset-to-border cleanup)
  assert.strictEqual(await storage.deleteStoredFile(bgRef), true);
  assert.ok(!(await storage.storedFileExists(bgRef)));
  assert.strictEqual(await storage.deleteStoredFile(bgRef), true); // delete is idempotent server-side
  assert.strictEqual(await storage.deleteStoredFile(null), false);

  // --- Local backend unchanged: template files still land on disk ---
  env.STORAGE_BACKEND = 'local';
  const before = objects.size;

  const localTpl = await storage.saveOfferTemplateFile(tplPdf, 'local_tpl.pdf');
  assert.ok(!localTpl.diskPath.startsWith('r2://'));
  assert.ok(localTpl.diskPath.includes('offer_templates'));
  assert.ok(fs.existsSync(localTpl.diskPath));
  assert.ok((await storage.readStoredFile(localTpl.diskPath)).equals(tplPdf));

  const localBg = await storage.saveTemplateImageFile(PNG_1PX, 'local_bg_test.png');
  assert.ok(!localBg.startsWith('r2://'));
  assert.ok(fs.existsSync(localBg));
  assert.strictEqual(objects.size, before); // nothing written to R2 in local mode

  // Old r2 refs stay readable after switching back to local
  assert.ok((await storage.readStoredFile('r2://offer_templates/my_offer_template.pdf')).equals(tplPdf));

  // Local cleanup via deleteStoredFile
  assert.strictEqual(await storage.deleteStoredFile(localTpl.diskPath), true);
  assert.ok(!fs.existsSync(localTpl.diskPath));
  assert.strictEqual(await storage.deleteStoredFile(localBg), true);
  assert.ok(!fs.existsSync(localBg));
  assert.strictEqual(await storage.deleteStoredFile(localBg), false);

  console.log('r2TemplateStorage tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
