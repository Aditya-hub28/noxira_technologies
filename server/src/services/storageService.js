const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const env = require('../config/env');
const r2 = require('./r2Client');

const R2_PREFIX = 'r2://';

function useR2() {
  return env.STORAGE_BACKEND === 'r2';
}

function isRemoteRef(ref) {
  return typeof ref === 'string' && ref.startsWith(R2_PREFIX);
}

function remoteKey(ref) {
  return ref.slice(R2_PREFIX.length);
}

function sha256Of(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// Writes a PDF to the active backend. Returns the stored reference
// (a disk path for 'local', 'r2://<key>' for 'r2') in the diskPath field.
async function persistPdf(subdir, safeFilename, pdfBuffer) {
  if (useR2()) {
    const key = subdir ? `${subdir}/${safeFilename}` : safeFilename;
    await r2.putObject(key, pdfBuffer);
    return `${R2_PREFIX}${key}`;
  }
  const dir = subdir ? path.join(env.STORAGE_DIR, subdir) : env.STORAGE_DIR;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const filePath = path.join(dir, safeFilename);
  await fs.promises.writeFile(filePath, pdfBuffer, { mode: 0o600 });
  return filePath;
}

/** True when the stored reference (disk path or r2:// ref) exists. */
async function storedFileExists(ref) {
  if (!ref) return false;
  if (isRemoteRef(ref)) return (await r2.headObject(remoteKey(ref))).exists;
  return fs.existsSync(ref);
}

/** Size in bytes of a stored file, 0 when missing. */
async function storedFileSize(ref) {
  if (!ref) return 0;
  if (isRemoteRef(ref)) return (await r2.headObject(remoteKey(ref))).size;
  return fs.existsSync(ref) ? fs.statSync(ref).size : 0;
}

/** Reads a stored file fully into a Buffer. */
async function readStoredFile(ref) {
  if (isRemoteRef(ref)) return r2.getObjectBuffer(remoteKey(ref));
  return fs.promises.readFile(ref);
}

/** Opens a read stream for a stored file. Rejects when the file is missing. */
async function openStoredReadStream(ref) {
  if (isRemoteRef(ref)) {
    const { stream } = await r2.getObjectStream(remoteKey(ref));
    return stream instanceof Readable ? stream : Readable.from(stream);
  }
  if (!fs.existsSync(ref)) {
    throw new Error('Stored file not found');
  }
  return fs.createReadStream(ref);
}

// Ensure base private storage directory exists
function ensureStorageDirectory() {
  if (!fs.existsSync(env.STORAGE_DIR)) {
    fs.mkdirSync(env.STORAGE_DIR, { recursive: true, mode: 0o700 });
  }
}

/**
 * Saves a certificate PDF buffer to private disk storage
 * Computes SHA-256 checksum for immutable internal integrity verification
 */
async function saveCertificateFile(certificateNumber, pdfBuffer) {
  if (!useR2()) ensureStorageDirectory();

  const safeFilename = `${certificateNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

  // Compute SHA-256 hash
  const sha256Checksum = sha256Of(pdfBuffer);

  const filePath = await persistPdf('', safeFilename, pdfBuffer);

  return {
    diskPath: filePath,
    filename: safeFilename,
    fileSizeBytes: pdfBuffer.length,
    sha256Checksum
  };
}

/**
 * Safely streams certificate file from private disk storage
 */
function getCertificateReadStream(filePath) {
  if (isRemoteRef(filePath)) {
    throw new Error('Use openStoredReadStream for r2 references');
  }
  if (!fs.existsSync(filePath)) {
    throw new Error('Certificate file not found on storage disk');
  }
  return fs.createReadStream(filePath);
}

/**
 * Verifies if file on disk matches stored SHA-256 checksum
 */
async function verifyFileIntegrity(filePath, expectedChecksum) {
  if (!(await storedFileExists(filePath))) return false;
  const fileBuffer = await readStoredFile(filePath);
  const currentChecksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  return currentChecksum === expectedChecksum;
}

/**
 * Saves an uploaded offer template PDF to private storage
 */
async function saveOfferTemplateFile(arg1, arg2) {
  let templateFilename, pdfBuffer;
  if (Buffer.isBuffer(arg1)) {
    pdfBuffer = arg1;
    templateFilename = typeof arg2 === 'string' ? arg2 : `template_${Date.now()}.pdf`;
  } else {
    templateFilename = typeof arg1 === 'string' ? arg1 : `template_${Date.now()}.pdf`;
    pdfBuffer = arg2;
  }

  const safeFilename = `${templateFilename.replace(/[^a-zA-Z0-9_.-]/g, '_')}`;
  const sha256Checksum = sha256Of(pdfBuffer);

  const filePath = await persistPdf('offer_templates', safeFilename, pdfBuffer);

  return {
    diskPath: filePath,
    filename: safeFilename,
    fileSizeBytes: pdfBuffer.length,
    sha256Checksum,
    toString() {
      return filePath;
    }
  };
}

/**
 * Saves a generated offer letter PDF to private storage
 */
async function saveOfferLetterPdf(arg1, arg2) {
  let offerLetterId, pdfBuffer;
  if (Buffer.isBuffer(arg1)) {
    pdfBuffer = arg1;
    offerLetterId = typeof arg2 === 'string' ? arg2 : `offer_${Date.now()}`;
  } else {
    offerLetterId = typeof arg1 === 'string' ? arg1 : `offer_${Date.now()}`;
    pdfBuffer = arg2;
  }

  const safeFilename = `${offerLetterId.replace(/[^a-zA-Z0-9_.-]/g, '_')}${offerLetterId.endsWith('.pdf') ? '' : '.pdf'}`;

  const sha256Checksum = sha256Of(pdfBuffer);

  const filePath = await persistPdf('offers', safeFilename, pdfBuffer);

  return {
    diskPath: filePath,
    filename: safeFilename,
    fileSizeBytes: pdfBuffer.length,
    sha256Checksum,
    toString() {
      return filePath;
    }
  };
}

async function saveLorTemplateFile(buffer, filename) {
  const safeFilename = String(filename || `lor_${Date.now()}.pdf`).replace(/[^a-zA-Z0-9_.-]/g, '_');
  const filePath = await persistPdf('lor_templates', safeFilename, buffer);
  return { diskPath: filePath, filename: safeFilename, fileSizeBytes: buffer.length, sha256Checksum: sha256Of(buffer), toString() { return filePath; } };
}

function imageContentType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

// Local directory for certificate background images (matches the historical
// server/storage/templates location used by the template controller).
function templateImageDir() {
  return path.resolve(env.STORAGE_DIR, '..', 'templates');
}

/**
 * Saves an uploaded certificate background image to the active backend.
 * Returns the stored reference (disk path for 'local', 'r2://templates/<file>' for 'r2').
 */
async function saveTemplateImageFile(arg1, arg2) {
  let imageBuffer, imageFilename;
  if (Buffer.isBuffer(arg1)) {
    imageBuffer = arg1;
    imageFilename = typeof arg2 === 'string' ? arg2 : `template_bg_${Date.now()}.png`;
  } else {
    imageFilename = typeof arg1 === 'string' ? arg1 : `template_bg_${Date.now()}.png`;
    imageBuffer = arg2;
  }

  const safeFilename = imageFilename.replace(/[^a-zA-Z0-9_.-]/g, '_');

  if (useR2()) {
    const key = `templates/${safeFilename}`;
    await r2.putObject(key, imageBuffer, imageContentType(safeFilename));
    return `${R2_PREFIX}${key}`;
  }

  const dir = templateImageDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const filePath = path.join(dir, safeFilename);
  await fs.promises.writeFile(filePath, imageBuffer, { mode: 0o600 });
  return filePath;
}

/** Deletes a stored file (disk path or r2:// ref). Returns true when something was removed. */
async function deleteStoredFile(ref) {
  if (!ref) return false;
  if (isRemoteRef(ref)) {
    await r2.deleteObject(remoteKey(ref));
    return true;
  }
  if (fs.existsSync(ref)) {
    await fs.promises.unlink(ref);
    return true;
  }
  return false;
}

module.exports = {
  isRemoteRef,
  storedFileExists,
  storedFileSize,
  readStoredFile,
  openStoredReadStream,
  saveLorTemplateFile,
  saveCertificateFile,
  getCertificateReadStream,
  verifyFileIntegrity,
  saveOfferTemplateFile,
  saveTemplateImageFile,
  deleteStoredFile,
  saveOfferLetterPdf
};
