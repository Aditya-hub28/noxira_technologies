process.env.NODE_ENV = 'test';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const lor = require('../src/services/lorPdfService');

(async () => {
  // 1. PNG template becomes a one-page PDF with the image's aspect ratio
  const png = await QRCode.toBuffer('template', { type: 'png', width: 400 });
  const norm = await lor.normalizeLorTemplateUpload(png);
  assert.strictEqual(norm.sourceKind, 'png');
  assert.strictEqual(norm.pageCount, 1);
  assert.ok(norm.pdfBuffer.slice(0, 5).toString() === '%PDF-');

  // 2. Garbage is rejected
  await assert.rejects(() => lor.normalizeLorTemplateUpload(Buffer.from('not a template at all')), /Unsupported/);

  // 3. Render with data + QR
  const tmp = path.join(os.tmpdir(), 'lor_test_template.pdf');
  fs.writeFileSync(tmp, norm.pdfBuffer);
  const template = {
    pdfStoragePath: tmp,
    fields: lor.DEFAULT_LOR_FIELDS.map((f) => ({ ...f, page: 1, x: 20, y: 20 + Math.random() * 10 }))
  };
  const cert = {
    certificateNumber: 'NOX-2026-FSD-0001',
    publicVerificationToken: 'abcdef0123456789abcdef0123456789',
    programTitle: 'Full-Stack Web Development',
    renderedSnapshot: { recipientName: 'Alex Doe', programTitle: 'Full-Stack Web Development', startDate: new Date('2026-10-26'), endDate: new Date('2026-11-26'), issueDate: new Date('2026-11-30') }
  };
  const data = lor.buildLorData(cert, { fullName: 'Alex Doe', email: 'alex@example.com' });
  const out = await lor.renderLorPdf(template, data);
  const doc = await PDFDocument.load(out);
  assert.strictEqual(doc.getPageCount(), 1);

  // 4. Required text field missing fails
  await assert.rejects(() => lor.renderLorPdf(template, { ...data, studentName: '' }), /Required/);

  fs.writeFileSync('/tmp/lor_test_out.pdf', out);
  console.log('lorStudio tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
