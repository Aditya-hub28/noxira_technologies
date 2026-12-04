const express = require('express');
const router = express.Router();
const Program = require('../models/Program');
const { readImage } = require('../services/programImageStorage');

// Public shape: an uploaded image becomes `imageUrl`; the raw timestamp is not exposed.
function withImageUrl(p) {
  const { imageUpdatedAt, ...rest } = p;
  if (imageUpdatedAt) {
    rest.imageUrl = `/api/v1/programs/${encodeURIComponent(p.code)}/image?v=${new Date(imageUpdatedAt).getTime()}`;
  }
  return rest;
}

/**
 * Public Programs Listing
 * Returns only active, current-offering-consistent programs (1 month / 4 weeks, Rs. 149).
 * Conflicting legacy programs are excluded until normalized.
 * Excludes internal batch and dates (startDate/endDate) from public view.
 * Sorted by category, then title.
 */
async function getPublicPrograms(req, res, next) {
  try {
    const programs = await Program.find({
      isActive: true,
      durationWeeks: 4,
      feeInr: 149
    })
      .select('code title description category durationWeeks feeInr seats syllabus tasks imageUpdatedAt -_id')
      .sort({ category: 1, title: 1 })
      .lean();

    res.json({
      success: true,
      programs: programs.map(withImageUrl)
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Public Program Detail
 * Returns a single active program by its code with public-safe attributes.
 * Only serves current-offering-consistent programs (4 weeks, Rs. 149).
 * Returns 404 if code is unknown, inactive, or unnormalized legacy offering.
 */
async function getPublicProgramByCode(req, res, next) {
  try {
    const cleanCode = (req.params.code || '').trim().toUpperCase();
    const program = await Program.findOne({
      code: cleanCode,
      isActive: true,
      durationWeeks: 4,
      feeInr: 149
    })
      .select('code title description category durationWeeks feeInr seats syllabus tasks imageUpdatedAt -_id')
      .lean();

    if (!program) {
      return res.status(404).json({
        success: false,
        message: `Program with code "${cleanCode}" not found or is currently inactive.`
      });
    }

    res.json({
      success: true,
      program: withImageUrl(program)
    });
  } catch (error) {
    next(error);
  }
}

router.get('/', getPublicPrograms);
router.get('/:code/image', async (req, res, next) => {
  try {
    const code = (req.params.code || '').trim().toUpperCase();
    const program = await Program.findOne({ code, isActive: true, durationWeeks: 4, feeInr: 149 })
      .select('+image +imageRef +imageContentType')
      .lean();
    const img = await readImage(program);
    if (!img) return res.status(404).end();
    res.set('Content-Type', img.contentType);
    res.set('Cache-Control', 'public, max-age=86400');
    res.set('X-Content-Type-Options', 'nosniff');
    res.send(img.data);
  } catch (error) {
    next(error);
  }
});
router.get('/:code', getPublicProgramByCode);

module.exports = router;
module.exports.getPublicPrograms = getPublicPrograms;
module.exports.getPublicProgramByCode = getPublicProgramByCode;
