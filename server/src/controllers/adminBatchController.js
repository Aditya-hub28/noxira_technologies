const Application = require('../models/Application');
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
        Application.countDocuments({ batchId, status: 'APPROVED', offerStatus: 'GENERATED' }),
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

    res.json({ success: true, count: batches.length, batches });
  } catch (error) {
    next(error);
  }
};
