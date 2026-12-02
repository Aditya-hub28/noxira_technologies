// Thin wrapper around Cloudflare R2 (S3-compatible). Only loaded when needed.
const env = require('../config/env');

let cachedClient = null;

function getR2Client() {
  if (!cachedClient) {
    const { S3Client } = require('@aws-sdk/client-s3');
    const { ACCOUNT_ID, ACCESS_KEY_ID, SECRET_ACCESS_KEY } = env.R2;
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: ACCESS_KEY_ID, secretAccessKey: SECRET_ACCESS_KEY }
    });
  }
  return cachedClient;
}

// Test hook: lets tests inject a fake client.
function setR2ClientForTests(client) {
  cachedClient = client;
}

async function putObject(key, body, contentType = 'application/pdf') {
  const { PutObjectCommand } = require('@aws-sdk/client-s3');
  await getR2Client().send(new PutObjectCommand({
    Bucket: env.R2.BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType
  }));
}

async function deleteObject(key) {
  const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
  await getR2Client().send(new DeleteObjectCommand({ Bucket: env.R2.BUCKET, Key: key }));
}

async function getObjectBuffer(key) {
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const res = await getR2Client().send(new GetObjectCommand({ Bucket: env.R2.BUCKET, Key: key }));
  const chunks = [];
  for await (const chunk of res.Body) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function getObjectStream(key) {
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const res = await getR2Client().send(new GetObjectCommand({ Bucket: env.R2.BUCKET, Key: key }));
  return { stream: res.Body, size: res.ContentLength };
}

async function headObject(key) {
  const { HeadObjectCommand } = require('@aws-sdk/client-s3');
  try {
    const res = await getR2Client().send(new HeadObjectCommand({ Bucket: env.R2.BUCKET, Key: key }));
    return { exists: true, size: res.ContentLength };
  } catch (err) {
    const status = err && err.$metadata && err.$metadata.httpStatusCode;
    if (status === 404 || err.name === 'NotFound' || err.name === 'NoSuchKey') return { exists: false, size: 0 };
    throw err;
  }
}

module.exports = { putObject, deleteObject, getObjectBuffer, getObjectStream, headObject, setR2ClientForTests };
