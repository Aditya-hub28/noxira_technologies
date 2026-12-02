process.env.NODE_ENV = 'test';
const assert = require('assert');
const { Readable } = require('stream');
const env = require('../src/config/env');
const r2 = require('../src/services/r2Client');
const storage = require('../src/services/storageService');
const { validateEnv } = require('../src/config/env');

// Fake S3-compatible client keyed by command class name.
const objects = new Map();
r2.setR2ClientForTests({
  async send(cmd) {
    const name = cmd.constructor.name;
    const { Key, Body } = cmd.input;
    if (name === 'PutObjectCommand') { objects.set(Key, Buffer.from(Body)); return {}; }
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

(async () => {
  const pdf = Buffer.from('%PDF-1.4 test pdf body');

  // R2 backend
  env.STORAGE_BACKEND = 'r2';
  env.R2.BUCKET = 'b';
  const cert = await storage.saveCertificateFile('NOX-2026-0001', pdf);
  assert.strictEqual(cert.diskPath, 'r2://NOX-2026-0001.pdf');
  assert.strictEqual(cert.fileSizeBytes, pdf.length);
  assert.ok(await storage.storedFileExists(cert.diskPath));
  assert.strictEqual(await storage.storedFileSize(cert.diskPath), pdf.length);
  assert.ok((await storage.readStoredFile(cert.diskPath)).equals(pdf));
  assert.ok(await storage.verifyFileIntegrity(cert.diskPath, cert.sha256Checksum));
  const chunks = [];
  for await (const c of await storage.openStoredReadStream(cert.diskPath)) chunks.push(c);
  assert.ok(Buffer.concat(chunks).equals(pdf));

  const offer = await storage.saveOfferLetterPdf('OFFER-1', pdf);
  assert.strictEqual(offer.diskPath, 'r2://offers/OFFER-1.pdf');
  assert.strictEqual(String(offer), 'r2://offers/OFFER-1.pdf');
  assert.ok(!(await storage.storedFileExists('r2://offers/missing.pdf')));
  assert.strictEqual(await storage.storedFileSize('r2://offers/missing.pdf'), 0);
  await assert.rejects(() => storage.readStoredFile('r2://offers/missing.pdf'));

  // Local backend still works and writes nothing to R2
  env.STORAGE_BACKEND = 'local';
  const before = objects.size;
  const local = await storage.saveOfferLetterPdf('LOCAL-OFFER-R2TEST', pdf);
  assert.ok(!local.diskPath.startsWith('r2://'));
  assert.strictEqual(objects.size, before);
  assert.ok(await storage.storedFileExists(local.diskPath));
  assert.ok((await storage.readStoredFile(local.diskPath)).equals(pdf));
  require('fs').unlinkSync(local.diskPath);
  // Old r2 refs stay readable after switching back to local config
  assert.ok(await storage.storedFileExists('r2://NOX-2026-0001.pdf'));

  // Production env validation
  const base = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(40),
    SMTP: { HOST: 'smtp.resend.com', USER: 'u', PASS: 'p', FROM: 'a@b.c' }, STORAGE_BACKEND: 'local', R2: {} };
  validateEnv(base);
  assert.throws(() => validateEnv({ ...base, STORAGE_BACKEND: 'r2' }), /R2_ACCOUNT_ID/);
  assert.throws(() => validateEnv({ ...base, STORAGE_BACKEND: 's3' }), /STORAGE_BACKEND/);
  validateEnv({ ...base, STORAGE_BACKEND: 'r2', R2: { ACCOUNT_ID: 'a', ACCESS_KEY_ID: 'b', SECRET_ACCESS_KEY: 'c', BUCKET: 'd' } });

  console.log('r2Storage tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
