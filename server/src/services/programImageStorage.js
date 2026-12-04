// Programme card images. Uses the existing Cloudflare R2 bucket when STORAGE_BACKEND=r2
// (images are served through the backend, so the bucket stays private and needs no public-read
// setup). Otherwise the image is kept in MongoDB, so it survives host restarts either way.
const env = require('../config/env');
const r2 = require('./r2Client');

const R2_PREFIX = 'r2://';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function useR2() {
  return env.STORAGE_BACKEND === 'r2';
}

/** Returns the fields to $set/$unset on the Program for a new image. */
async function storeImage(code, buffer, contentType, previousRef) {
  const now = new Date();
  if (useR2()) {
    const key = `programme-images/${code}-${now.getTime()}.${EXT[contentType] || 'jpg'}`;
    await r2.putObject(key, buffer, contentType);
    if (previousRef && previousRef.startsWith(R2_PREFIX)) {
      await r2.deleteObject(previousRef.slice(R2_PREFIX.length)).catch(() => {});
    }
    return { $set: { imageRef: `${R2_PREFIX}${key}`, imageContentType: contentType, imageUpdatedAt: now }, $unset: { image: 1 } };
  }
  if (previousRef && previousRef.startsWith(R2_PREFIX) && env.R2 && env.R2.BUCKET) {
    await r2.deleteObject(previousRef.slice(R2_PREFIX.length)).catch(() => {});
  }
  return { $set: { image: { data: buffer, contentType }, imageUpdatedAt: now }, $unset: { imageRef: 1, imageContentType: 1 } };
}

async function removeStoredImage(previousRef) {
  if (previousRef && previousRef.startsWith(R2_PREFIX)) {
    await r2.deleteObject(previousRef.slice(R2_PREFIX.length)).catch(() => {});
  }
}

/** Returns { data, contentType } or null. `program` must include imageRef and image. */
async function readImage(program) {
  if (!program) return null;
  if (program.imageRef && program.imageRef.startsWith(R2_PREFIX)) {
    const data = await r2.getObjectBuffer(program.imageRef.slice(R2_PREFIX.length));
    return { data, contentType: program.imageContentType || 'image/jpeg' };
  }
  const img = program.image;
  if (img && img.data) {
    return { data: Buffer.from(img.data.buffer ? img.data.buffer : img.data), contentType: img.contentType || 'image/jpeg' };
  }
  return null;
}

module.exports = { storeImage, removeStoredImage, readImage };
