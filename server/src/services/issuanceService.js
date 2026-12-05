const crypto = require('crypto');
const Certificate = require('../models/Certificate');
const Participant = require('../models/Participant');
const OfferLetter = require('../models/OfferLetter');
const Template = require('../models/Template');
const AuditLog = require('../models/AuditLog');
const { checkReleaseEligibility } = require('./releaseGateService');
const { generate128BitToken } = require('./qrService');
const { istDay, toNoonIst } = require('./offerStartDate');
const { generateCertificatePdf } = require('./pdfService');
const { saveCertificateFile } = require('./storageService');

/**
 * Computes deterministic award key to prevent duplicate certification awards
 */
function computeAwardKey(participantId, programCode, batchId) {
  return crypto
    .createHash('sha256')
    .update(`${participantId}:${programCode.toUpperCase()}:${batchId.toUpperCase()}`)
    .digest('hex');
}

/**
 * Generates human readable certificate ID: NOX-<YEAR>-<PROGRAM>-<SEQUENCE>
 * Collision-safe with collision check
 */
async function generateNextCertificateNumber(programCode) {
  const year = new Date().getFullYear();
  const cleanCode = programCode.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
  
  const count = await Certificate.countDocuments();
  let sequence = count + 1;
  let candidate = `NOX-${year}-${cleanCode}-${String(sequence).padStart(4, '0')}`;

  while (await Certificate.exists({ certificateNumber: candidate })) {
    sequence++;
    candidate = `NOX-${year}-${cleanCode}-${String(sequence).padStart(4, '0')}`;
  }
  
  return candidate;
}

// Same day-of-month in the next month, stored at 12:00 IST like offer dates,
// so 10 Dec 2026 -> 10 Jan 2027 and 1 Dec -> 1 Jan. Clamped to the month's last day.
function sameDayNextMonth(startDate) {
  const { y, m, d } = istDay(startDate);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const dim = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return toNoonIst(ny, nm, Math.min(d, dim));
}

// Normalize an admin-entered date (Date or 'YYYY-MM-DD') to 12:00 IST on its
// IST calendar day, so it prints as the same day everywhere.
function toIstCalendarDay(value) {
  const d = value instanceof Date ? value : new Date(`${String(value).trim()}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid certificate date.');
  const { y, m, d: day } = istDay(d);
  return toNoonIst(y, m, day);
}

// Certificate dates rule: one range per batch. Start = the offer letter start
// date (the cohort 1st/10th/20th), end = the same day next month. Dates typed
// at Batch Issuance win. Never falls back to the programme record's default
// dates - those are just its creation time and produced "Conducted on <day>".
async function resolveCertificateDates(participant, overrideDates) {
  const oStart = overrideDates?.startDate;
  const oEnd = overrideDates?.endDate;
  if ((oStart && !oEnd) || (!oStart && oEnd)) {
    throw new Error('Certificate dates must be given as a pair: both start and end.');
  }

  let startDate;
  let endDate;
  if (oStart && oEnd) {
    startDate = toIstCalendarDay(oStart);
    endDate = toIstCalendarDay(oEnd);
  } else {
    const offer = await OfferLetter.findOne({
      participantId: participant._id,
      'programSnapshot.startDate': { $ne: null }
    }).sort({ issuedAt: -1 }).lean();
    if (!offer) {
      throw new Error('Certificate dates are required: enter start and end dates at Batch Issuance (no offer letter start date found for this participant).');
    }
    startDate = toIstCalendarDay(offer.programSnapshot.startDate);
    endDate = sameDayNextMonth(startDate);
  }

  if (!(endDate > startDate)) {
    throw new Error('Certificate end date must be after the start date.');
  }
  return { startDate, endDate };
}

/**
 * Issues a certificate for an approved/eligible participant with strict idempotency and durability
 */
async function issueCertificateForParticipant({
  participantId,
  adminId,
  idempotencyKey,
  overrideDates
}) {
  const participant = await Participant.findById(participantId);
  if (!participant) {
    throw new Error('Participant not found');
  }

  // 1. Completion Gate Validation
  if (participant.completionStatus !== 'ELIGIBLE') {
    throw new Error(`Participant completion status is "${participant.completionStatus}". Only "ELIGIBLE" participants can receive a certificate.`);
  }

  // 1b. Module 9 release gate: payment VERIFIED + review PASSED on the SAME
  // submission bound to this participant (email + programme). This runs on
  // EVERY issuance (bulk batch or single) because it lives in the one
  // issuance choke point. There is no automatic release path anywhere.
  const releaseGate = await checkReleaseEligibility(participant);
  if (!releaseGate.eligible) {
    throw new Error(`Certificate release gate not satisfied: ${releaseGate.reasons.join('; ')}`);
  }

  // 2. Deterministic Award Key
  const completionAwardKey = computeAwardKey(participant._id, participant.programCode, participant.batchId);

  // 3. Check for existing certificate record
  let existingCert = await Certificate.findOne({ completionAwardKey });
  
  if (existingCert) {
    if (existingCert.status === 'ISSUED') {
      // Idempotent return: already successfully issued
      return { certificate: existingCert, isResumed: false, message: 'Already issued' };
    }
    if (existingCert.status === 'GENERATING') {
      throw new Error('Certificate generation is currently in-progress. Please wait.');
    }
    // If FAILED, we will resume this exact record instead of creating another one
  }

  // 4. Resolve dates & template
  const { startDate, endDate } = await resolveCertificateDates(participant, overrideDates);
  const issueDate = new Date();

  const template = await Template.findOne({ isActive: true }) || {
    signatory: { name: 'Aditya Jha', title: 'Managing Director & Lead Architect' },
    version: '1.0.0'
  };

  // Safe Signatory resolution (supports both top-level and layout.signatory)
  const activeSignatory = (template && (template.signatory || template.layout?.signatory)) || {
    name: 'Aditya Jha',
    title: 'Managing Director & Lead Architect'
  };

  // 5. Create or reuse Certificate Draft Record
  let certRecord = existingCert;
  if (!certRecord) {
    const certNumber = await generateNextCertificateNumber(participant.programCode);
    const publicToken = generate128BitToken();

    certRecord = new Certificate({
      certificateNumber: certNumber,
      publicVerificationToken: publicToken,
      completionAwardKey,
      idempotencyKey: idempotencyKey || publicToken,
      participantId: participant._id,
      programCode: participant.programCode,
      programTitle: participant.programTitle,
      batchId: participant.batchId,
      renderedSnapshot: {
        recipientName: participant.fullName,
        programTitle: participant.programTitle,
        startDate,
        endDate,
        issueDate,
        authorizedSignatoryName: activeSignatory.name,
        authorizedSignatoryTitle: activeSignatory.title,
        templateVersion: template.version || '1.0.0'
      },
      status: 'GENERATING',
      approvedBy: adminId,
      approvedAt: new Date(),
      releaseGate: {
        submissionId: releaseGate.submissionId,
        checkedAt: new Date(),
        checkedBy: adminId
      }
    });
    await certRecord.save();
  } else {
    certRecord.status = 'GENERATING';
    certRecord.releaseGate = {
      submissionId: releaseGate.submissionId,
      checkedAt: new Date(),
      checkedBy: adminId
    };
    await certRecord.save();
  }

  // 6. Generate PDF and Save to Disk (Atomic Storage Gate)
  try {
    const pdfBuffer = await generateCertificatePdf({
      recipientName: certRecord.renderedSnapshot.recipientName,
      programTitle: certRecord.renderedSnapshot.programTitle,
      startDate: certRecord.renderedSnapshot.startDate,
      endDate: certRecord.renderedSnapshot.endDate,
      issueDate: certRecord.renderedSnapshot.issueDate,
      certificateNumber: certRecord.certificateNumber,
      publicVerificationToken: certRecord.publicVerificationToken,
      signatoryName: certRecord.renderedSnapshot.authorizedSignatoryName,
      signatoryTitle: certRecord.renderedSnapshot.authorizedSignatoryTitle,
      isDraft: false,
      backgroundImagePath: template.backgroundAssetPath,
      customLayout: template.layout
    });

    const fileMeta = await saveCertificateFile(certRecord.certificateNumber, pdfBuffer);

    // 7. Atomic Commit: Mark ISSUED only when file is safely stored on disk
    certRecord.fileStorage = {
      diskPath: fileMeta.diskPath,
      fileSizeBytes: fileMeta.fileSizeBytes,
      sha256Checksum: fileMeta.sha256Checksum,
      mimeType: 'application/pdf'
    };
    certRecord.status = 'ISSUED';
    await certRecord.save();

    // Link participant
    participant.isIssued = true;
    participant.activeCertificateId = certRecord._id;
    await participant.save();

    // Audit Log
    await AuditLog.create({
      actorId: adminId,
      actorType: 'ADMIN',
      action: 'CERTIFICATE_ISSUED',
      targetEntity: 'CERTIFICATE',
      targetId: certRecord._id,
      summary: `Certificate ${certRecord.certificateNumber} issued to ${participant.fullName}`,
      metadata: {
        certificateNumber: certRecord.certificateNumber,
        checksum: fileMeta.sha256Checksum,
        filesize: fileMeta.fileSizeBytes,
        releaseGateSubmissionId: releaseGate.submissionId
      }
    });

    return { certificate: certRecord, isResumed: !!existingCert, message: 'Successfully issued' };
  } catch (err) {
    // If generation or file storage fails, mark as FAILED (resumable)
    certRecord.status = 'FAILED';
    await certRecord.save();
    throw new Error(`Failed to store certificate: ${err.message}`);
  }
}

module.exports = {
  issueCertificateForParticipant,
  computeAwardKey,
  resolveCertificateDates,
  sameDayNextMonth
};
