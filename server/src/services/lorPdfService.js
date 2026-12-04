const { PDFDocument } = require('pdf-lib');
const offerPdfService = require('./offerPdfService');
const lorLetterService = require('./lorLetterService');

// Fields the admin can place on an LOR template. Ids match what the renderer
// resolves (see resolveValue in offerPdfService); certificateNumber and
// studentEmail come straight from the data object.
const LOR_FIELD_CATALOG = [
  { id: 'studentName', label: 'Student Name' },
  { id: 'programTitle', label: 'Programme Title' },
  { id: 'certificateNumber', label: 'Certificate ID' },
  { id: 'issueDate', label: 'Issue Date' },
  { id: 'startDate', label: 'Start Date' },
  { id: 'endDate', label: 'End Date' },
  { id: 'durationWeeks', label: 'Duration (Weeks)' },
  { id: 'studentEmail', label: 'Student Email' },
  { id: 'batchId', label: 'Batch' },
  { id: 'applicationId', label: 'Student ID' },
  { id: 'gender', label: 'Gender' }
];

// Starting positions for A4 landscape (841.89 x 595.28 pt). The admin drags them
// into place in the studio.
const DEFAULT_LOR_FIELDS = [
  { id: 'studentName', label: 'Student Name', page: 1, x: 120, y: 230, fontSize: 28, fontColor: '#0f172a', alignment: 'center', maxWidth: 600, isRequired: true },
  { id: 'programTitle', label: 'Programme Title', page: 1, x: 120, y: 300, fontSize: 18, fontColor: '#0f172a', alignment: 'center', maxWidth: 600, isRequired: true },
  { id: 'startDate', label: 'Start Date', page: 1, x: 220, y: 340, fontSize: 12, fontColor: '#334155', alignment: 'left', maxWidth: 160, isRequired: false },
  { id: 'endDate', label: 'End Date', page: 1, x: 460, y: 340, fontSize: 12, fontColor: '#334155', alignment: 'left', maxWidth: 160, isRequired: false },
  { id: 'issueDate', label: 'Issue Date', page: 1, x: 120, y: 500, fontSize: 11, fontColor: '#334155', alignment: 'left', maxWidth: 160, isRequired: true },
  { id: 'certificateNumber', label: 'Certificate ID', page: 1, x: 560, y: 500, fontSize: 11, fontColor: '#334155', alignment: 'right', maxWidth: 160, isRequired: false }
];

const MAX_BYTES = 10 * 1024 * 1024;

function detectKind(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;
  if (buffer.slice(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  return null;
}

/**
 * Accepts a PDF, PNG or JPG template. Images become a one-page PDF whose page
 * has the image's aspect ratio (long edge 841.89 pt), so the studio and the
 * renderer only ever deal with PDFs.
 * Returns { pdfBuffer, pageCount, pageDimensions, sourceKind }.
 */
async function normalizeLorTemplateUpload(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Invalid file data provided.');
  }
  if (buffer.length > MAX_BYTES) {
    throw new Error('Template file exceeds the 10 MB limit.');
  }
  const kind = detectKind(buffer);
  if (!kind) {
    throw new Error('Unsupported file. Upload a PDF, PNG or JPG template.');
  }
  let pdfBuffer = buffer;
  if (kind !== 'pdf') {
    const doc = await PDFDocument.create();
    const img = kind === 'png' ? await doc.embedPng(buffer) : await doc.embedJpg(buffer);
    const scale = 841.89 / Math.max(img.width, img.height);
    const w = Math.round(img.width * scale * 100) / 100;
    const h = Math.round(img.height * scale * 100) / 100;
    const page = doc.addPage([w, h]);
    page.drawImage(img, { x: 0, y: 0, width: w, height: h });
    pdfBuffer = Buffer.from(await doc.save());
  }
  const validation = await offerPdfService.validateUploadedOfferPdf(pdfBuffer);
  return { pdfBuffer, sourceKind: kind, ...validation };
}

/**
 * Renders a personalised LOR PDF from a LorTemplate document (or plain object
 * with pdfStoragePath + fields).
 */
async function renderLorPdf(template, data, options = {}) {
  return offerPdfService.renderOfferPdf(template, data, options);
}

/** Builds the per-student data object from a Certificate + Participant (+ optional Application). */
function buildLorData(cert, participant, application) {
  const snap = (cert && cert.renderedSnapshot) || {};
  return {
    studentName: snap.recipientName || (participant && participant.fullName) || '',
    studentEmail: (participant && participant.email) || '',
    programTitle: snap.programTitle || (cert && cert.programTitle) || '',
    batchId: (cert && cert.batchId) || '',
    certificateNumber: (cert && cert.certificateNumber) || '',
    applicationId: (application && application.applicationId) || '',
    gender: (participant && participant.gender) || '',
    startDate: snap.startDate,
    endDate: snap.endDate,
    issueDate: snap.issueDate || new Date(),
    durationWeeks: snap.startDate && snap.endDate
      ? Math.max(1, Math.round((new Date(snap.endDate) - new Date(snap.startDate)) / (7 * 24 * 3600 * 1000)))
      : undefined
  };
}

/**
 * Renders the LOR for a certificate. Uses the active studio template when one
 * exists, otherwise the built-in NOXIRA letter. Throws on failure so the
 * caller can fail the job visibly.
 */
async function renderLorForCertificate(cert, participant) {
  const Application = require('../models/Application');
  const LorTemplate = require('../models/LorTemplate');
  const application = participant && cert
    ? await Application.findOne({ participantId: participant._id, programCode: cert.programCode }).lean()
    : null;
  const data = buildLorData(cert, participant, application);
  const activeLor = await LorTemplate.findOne({ isActive: true, isSample: false });
  if (activeLor && !activeLor.isBuiltin) return renderLorPdf(activeLor, data);
  return lorLetterService.renderStandardLor(data);
}

module.exports = {
  renderLorForCertificate,
  LOR_FIELD_CATALOG,
  DEFAULT_LOR_FIELDS,
  normalizeLorTemplateUpload,
  renderLorPdf,
  buildLorData
};
