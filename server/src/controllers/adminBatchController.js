const Application = require('../models/Application');
const Batch = require('../models/Batch');
const Participant = require('../models/Participant');
const Certificate = require('../models/Certificate');
const Submission = require('../models/Submission');
const DeliveryJob = require('../models/DeliveryJob');

/**
 * Batch summary for the batch-cards-first admin screens.
 *
 * A "batch" is the shared batchId string stamped on Applications,
 * Participants and Certificates (e.g. BATCH-2026-Q4). This endpoint is a
 * read-only aggregate: it changes nothing and only reports per-batch counts
 * so the admin can pick a batch before drilling into a section.
 */
exports.listBatches = async (req, res, next) => {
  try {
    const [appBatches, participantBatches, certBatches] = await Promise.all([
      Application.distinct('batchId'),
      Participant.distinct('batchId'),
      Certificate.distinct('batchId')
    ]);

    const batchIds = [...new Set([...appBatches, ...participantBatches, ...certBatches])]
      .filter(Boolean)
      .sort();

    const batches = await Promise.all(batchIds.map(async (batchId) => {
      const matchedApps = await Application.find({ batchId }).select('_id').lean();
      const appObjectIds = matchedApps.map((a) => a._id);
      const submissionMatch = appObjectIds.length ? { applicationId: { $in: appObjectIds } } : { _id: null };

      // Same "unsent" definition as GET /certificates?emailStatus=unsent:
      // a certificate with no delivery job yet.
      const emailedCertIds = await DeliveryJob.distinct('certificateId');

      const [
        applications,
        awaitingDecision,
        approved,
        offersGenerated,
        paymentsAwaitingVerification,
        reviewsPassed,
        reviewsAwaiting,
        certificatesIssued,
        certificatesAwaitingEmail
      ] = await Promise.all([
        Application.countDocuments({ batchId }),
        Application.countDocuments({ batchId, status: { $in: ['APPLIED', 'UNDER_REVIEW'] } }),
        Application.countDocuments({ batchId, status: 'APPROVED' }),
        Application.countDocuments({ batchId, status: 'APPROVED', offerState: 'GENERATED' }),
        Submission.countDocuments({ ...submissionMatch, paymentState: { $ne: 'VERIFIED' } }),
        Participant.countDocuments({ batchId, completionStatus: 'ELIGIBLE' }),
        Participant.countDocuments({ batchId, completionStatus: 'PENDING' }),
        Certificate.countDocuments({ batchId, status: { $in: ['ISSUED', 'REVOKED', 'REPLACED'] } }),
        Certificate.countDocuments({ batchId, status: 'ISSUED', _id: { $nin: emailedCertIds } })
      ]);

      return {
        batchId,
        applications,
        awaitingDecision,
        approved,
        offersGenerated,
        paymentsAwaitingVerification,
        reviewsPassed,
        reviewsAwaiting,
        certificatesIssued,
        certificatesAwaitingEmail
      };
    }));

    // Manually created batches with no students yet must still appear.
    const known = await Batch.find({ isActive: true }).lean();
    const seen = new Set(batches.map((b) => b.batchId));
    for (const k of known) {
      if (!seen.has(k.batchId)) {
        batches.push({
          batchId: k.batchId,
          applications: 0, awaitingDecision: 0, approved: 0, offersGenerated: 0,
          paymentsAwaitingVerification: 0, reviewsPassed: 0, reviewsAwaiting: 0,
          certificatesIssued: 0, certificatesAwaitingEmail: 0
        });
      }
    }
    const meta = Object.fromEntries(known.map((k) => [k.batchId, { startDate: k.startDate, endDate: k.endDate }]));
    batches.forEach((b) => { const m = meta[b.batchId]; if (m) { b.startDate = m.startDate; b.endDate = m.endDate; } });
    batches.sort((a, b) => String(b.batchId).localeCompare(String(a.batchId)));

    res.json({ success: true, count: batches.length, batches });
  } catch (error) {
    next(error);
  }
};

/**
 * Create a batch manually. End date is the same day next month (per owner
 * rule). batchId is a plain uppercase identifier; duplicates are rejected.
 */
exports.createBatch = async (req, res, next) => {
  try {
    const batchId = String(req.body.batchId || '').trim().toUpperCase();
    const { startDate, note } = req.body;
    if (!batchId || !/^[A-Z0-9][A-Z0-9-]{1,38}[A-Z0-9]$/.test(batchId)) {
      return res.status(400).json({ success: false, message: 'A batch id of 3-40 letters, digits and dashes is required (e.g. BATCH-2026-Q4).' });
    }
    const start = new Date(startDate);
    if (!startDate || Number.isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: 'A valid start date is required.' });
    }
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);

    const existing = await Batch.findOne({ batchId });
    if (existing) {
      return res.status(409).json({ success: false, message: `Batch ${batchId} already exists.` });
    }
    const batch = await Batch.create({
      batchId,
      startDate: start,
      endDate: end,
      note: String(note || '').trim(),
      createdBy: req.admin._id
    });
    res.status(201).json({ success: true, batch });
  } catch (error) {
    next(error);
  }
};
