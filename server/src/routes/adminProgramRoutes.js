const express = require('express');
const router = express.Router();
const Program = require('../models/Program');
const { requireAuth, requireRole } = require('../middleware/auth');
const { storeImage, removeStoredImage } = require('../services/programImageStorage');
const { PROGRAM_CATEGORIES, CATALOGUE_PROGRAMS, seedProgramCatalogue } = require('../config/programsCatalogue');

// All admin program routes require authentication
router.use(requireAuth);

/**
 * Programme code from a title: uppercase words joined with hyphens, max 40 chars.
 * Adds -2, -3 ... until unique.
 */
function slugProgramCode(title) {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' AND ')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

async function generateProgramCode(title) {
  const base = slugProgramCode(title);
  if (!base) return '';
  let candidate = base;
  for (let n = 2; await Program.exists({ code: candidate }); n += 1) {
    candidate = `${base.slice(0, 40 - String(n).length - 1)}-${n}`;
  }
  return candidate;
}

/**
 * GET /api/v1/admin/programs
 * Lists all programs, including inactive ones.
 */
async function adminGetPrograms(req, res, next) {
  try {
    const programs = await Program.find()
      .sort({ category: 1, title: 1 })
      .lean();

    const normalizedPrograms = programs.map(p => ({
      ...p,
      needsNormalization: p.durationWeeks !== 4 || p.feeInr !== 149
    }));

    res.json({
      success: true,
      programs: normalizedPrograms
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/admin/programs
 * Creates a new program.
 * Code is optional: when empty it is generated from the title. Always unique.
 */
// Built-in categories plus any new one an admin typed. Reuses the existing spelling if it matches ignoring case.
async function resolveCategory(raw) {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { value: undefined };
  if (clean.length < 2 || clean.length > 40) {
    return { error: 'Category name must be 2 to 40 characters.' };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 &+.\/'-]*$/.test(clean)) {
    return { error: 'Category name can use letters, numbers, spaces and & + . / - only.' };
  }
  const lower = clean.toLowerCase();
  const builtIn = PROGRAM_CATEGORIES.find(c => c.toLowerCase() === lower);
  if (builtIn) return { value: builtIn };
  const existing = await Program.distinct('category');
  const match = existing.find(c => c && c.toLowerCase() === lower);
  return { value: match || clean };
}

async function adminCreateProgram(req, res, next) {
  try {
    const {
      code,
      title,
      category,
      description,
      durationWeeks,
      feeInr,
      seats,
      startDate,
      endDate,
      syllabus,
      tasks,
      learningMaterials,
      isActive
    } = req.body;

    // 1. Title is needed first: the code is generated from it when none is given.
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Program title is required.'
      });
    }

    // 2. Code: an explicit code is honoured (existing catalogue codes); otherwise it is
    // generated from the title and made unique.
    let cleanCode;
    if (typeof code === 'string' && code.trim()) {
      cleanCode = code.trim().toUpperCase();
      if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(cleanCode) || cleanCode.length < 2 || cleanCode.length > 40) {
        return res.status(400).json({
          success: false,
          message: 'Code must be 2 to 40 characters: letters, numbers and single hyphens only (for example DEV-01).'
        });
      }
      const existing = await Program.findOne({ code: cleanCode });
      if (existing) {
        return res.status(409).json({
          success: false,
          message: `Program with code "${cleanCode}" already exists.`
        });
      }
    } else {
      cleanCode = await generateProgramCode(title);
      if (!cleanCode) {
        return res.status(400).json({
          success: false,
          message: 'Could not make a programme code from this title. Use letters or numbers in the title.'
        });
      }
    }

    // 3. Category Validation
    const catResult = await resolveCategory(category);
    if (catResult.error) {
      return res.status(400).json({ success: false, message: catResult.error });
    }
    const cleanCategory = catResult.value;

    // 4. Numeric Validations (1-Month / Rs. 149 Model strictly enforced)
    if (durationWeeks !== undefined && durationWeeks !== null && durationWeeks !== '') {
      const num = Number(durationWeeks);
      if (num !== 4) {
        return res.status(400).json({
          success: false,
          message: 'Program duration must be 4 weeks (1 month).'
        });
      }
    }

    if (feeInr !== undefined && feeInr !== null && feeInr !== '') {
      const num = Number(feeInr);
      if (num !== 149) {
        return res.status(400).json({
          success: false,
          message: 'Task Submission & Review Fee must be 149 INR.'
        });
      }
    }

    if (seats !== undefined && seats !== null && seats !== '') {
      const num = Number(seats);
      if (isNaN(num) || num < 0) {
        return res.status(400).json({
          success: false,
          message: 'Seats must be a non-negative number.'
        });
      }
    }

    // 5. Date Validation
    let parsedStartDate = null;
    let parsedEndDate = null;
    if (startDate) {
      parsedStartDate = new Date(startDate);
      if (isNaN(parsedStartDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid start date format.' });
      }
    }
    if (endDate) {
      parsedEndDate = new Date(endDate);
      if (isNaN(parsedEndDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid end date format.' });
      }
    }

    if (parsedStartDate && parsedEndDate && parsedEndDate < parsedStartDate) {
      return res.status(400).json({
        success: false,
        message: 'End date must be on or after start date.'
      });
    }

    // 6. Syllabus and Tasks array normalization
    const cleanArray = (val) => {
      if (!val) return [];
      if (Array.isArray(val)) {
        return val.map(item => String(item).trim()).filter(Boolean);
      }
      if (typeof val === 'string') {
        return val.split('\n').map(item => item.trim()).filter(Boolean);
      }
      return [];
    };

    const newProgram = new Program({
      code: cleanCode,
      title: title.trim(),
      category: cleanCategory,
      description: description ? description.trim() : '',
      durationWeeks: 4,
      feeInr: 149,
      seats: seats !== undefined && seats !== null && seats !== '' ? Number(seats) : undefined,
      startDate: parsedStartDate || undefined,
      endDate: parsedEndDate || undefined,
      syllabus: cleanArray(syllabus),
      tasks: cleanArray(tasks),
      learningMaterials: cleanArray(learningMaterials),
      isActive: isActive !== undefined ? Boolean(isActive) : true
    });

    await newProgram.save();

    res.status(201).json({
      success: true,
      message: 'Program created successfully.',
      program: newProgram
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/admin/programs/:code
 * Updates an existing program.
 * Code itself is immutable.
 */
async function adminUpdateProgram(req, res, next) {
  try {
    const cleanCode = (req.params.code || '').trim().toUpperCase();
    const program = await Program.findOne({ code: cleanCode });

    if (!program) {
      return res.status(404).json({
        success: false,
        message: `Program with code "${cleanCode}" not found.`
      });
    }

    const {
      title,
      category,
      description,
      durationWeeks,
      feeInr,
      seats,
      startDate,
      endDate,
      syllabus,
      tasks,
      learningMaterials,
      isActive
    } = req.body;

    // 1. Title Validation
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Program title cannot be empty.'
        });
      }
      program.title = title.trim();
    }

    // 2. Category Validation
    if (category !== undefined) {
      const catResult = await resolveCategory(category);
      if (catResult.error) {
        return res.status(400).json({ success: false, message: catResult.error });
      }
      program.category = catResult.value;
    }

    // 3. Description
    if (description !== undefined) {
      program.description = typeof description === 'string' ? description.trim() : '';
    }

    // 4. Numeric Validations (1-Month / Rs. 149 Model strictly enforced)
    if (durationWeeks !== undefined) {
      if (durationWeeks === null || durationWeeks === '') {
        return res.status(400).json({
          success: false,
          message: 'Program duration must be 4 weeks (1 month).'
        });
      }
      const num = Number(durationWeeks);
      if (num !== 4) {
        return res.status(400).json({
          success: false,
          message: 'Program duration must be 4 weeks (1 month).'
        });
      }
      program.durationWeeks = 4;
    }

    if (feeInr !== undefined) {
      if (feeInr === null || feeInr === '') {
        return res.status(400).json({
          success: false,
          message: 'Task Submission & Review Fee must be 149 INR.'
        });
      }
      const num = Number(feeInr);
      if (num !== 149) {
        return res.status(400).json({
          success: false,
          message: 'Task Submission & Review Fee must be 149 INR.'
        });
      }
      program.feeInr = 149;
    }

    if (seats !== undefined) {
      if (seats === null || seats === '') {
        program.seats = undefined;
      } else {
        const num = Number(seats);
        if (isNaN(num) || num < 0) {
          return res.status(400).json({
            success: false,
            message: 'Seats must be a non-negative number.'
          });
        }
        program.seats = num;
      }
    }

    // 5. Date Validation
    let targetStartDate = program.startDate;
    let targetEndDate = program.endDate;

    if (startDate !== undefined) {
      if (startDate === null || startDate === '') {
        targetStartDate = null;
        program.startDate = undefined;
      } else {
        const d = new Date(startDate);
        if (isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: 'Invalid start date format.' });
        }
        targetStartDate = d;
        program.startDate = d;
      }
    }

    if (endDate !== undefined) {
      if (endDate === null || endDate === '') {
        targetEndDate = null;
        program.endDate = undefined;
      } else {
        const d = new Date(endDate);
        if (isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: 'Invalid end date format.' });
        }
        targetEndDate = d;
        program.endDate = d;
      }
    }

    if (targetStartDate && targetEndDate && new Date(targetEndDate) < new Date(targetStartDate)) {
      return res.status(400).json({
        success: false,
        message: 'End date must be on or after start date.'
      });
    }

    // 6. Syllabus & Tasks
    const cleanArray = (val) => {
      if (!val) return [];
      if (Array.isArray(val)) {
        return val.map(item => String(item).trim()).filter(Boolean);
      }
      if (typeof val === 'string') {
        return val.split('\n').map(item => item.trim()).filter(Boolean);
      }
      return [];
    };

    if (syllabus !== undefined) {
      program.syllabus = cleanArray(syllabus);
    }
    if (tasks !== undefined) {
      program.tasks = cleanArray(tasks);
    }
    if (learningMaterials !== undefined) {
      program.learningMaterials = cleanArray(learningMaterials);
    }

    // 7. Active State Toggle
    if (isActive !== undefined) {
      program.isActive = Boolean(isActive);
    }

    await program.save();

    const returnedProgram = program.toObject();
    returnedProgram.needsNormalization = returnedProgram.durationWeeks !== 4 || returnedProgram.feeInr !== 149;

    res.json({
      success: true,
      message: 'Program updated successfully.',
      program: returnedProgram
    });
  } catch (error) {
    next(error);
  }
}

const MAX_IMAGE_BYTES = 400 * 1024;
function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

/**
 * PUT /api/v1/admin/programs/:code/image   body: { image: "data:image/...;base64,..." }
 * DELETE removes it (the card goes back to the code-based photo).
 */
async function adminSetProgramImage(req, res, next) {
  try {
    const code = (req.params.code || '').trim().toUpperCase();
    const raw = req.body && req.body.image;
    const m = typeof raw === 'string' && raw.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) return res.status(400).json({ success: false, message: 'Upload a JPEG, PNG or WebP image.' });
    const buf = Buffer.from(m[1].replace(/\s/g, ''), 'base64');
    if (buf.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ success: false, message: 'Image is too large (max 400 KB after resizing).' });
    }
    const type = sniffImage(buf);
    if (!type) return res.status(400).json({ success: false, message: 'That file is not a valid JPEG, PNG or WebP image.' });
    const current = await Program.findOne({ code }).select('+imageRef').lean();
    if (!current) return res.status(404).json({ success: false, message: `Program with code "${code}" not found.` });
    let update;
    try {
      update = await storeImage(code, buf, type, current.imageRef);
    } catch (storageErr) {
      console.error('Programme image storage failed:', storageErr && storageErr.message);
      return res.status(502).json({ success: false, message: 'Could not save the image to storage. Try again in a minute.' });
    }
    const program = await Program.findOneAndUpdate({ code }, update, { new: true }).lean();
    res.json({ success: true, message: 'Image saved.', imageUpdatedAt: program.imageUpdatedAt });
  } catch (error) {
    next(error);
  }
}

async function adminDeleteProgramImage(req, res, next) {
  try {
    const code = (req.params.code || '').trim().toUpperCase();
    const current = await Program.findOne({ code }).select('+imageRef').lean();
    if (!current) return res.status(404).json({ success: false, message: `Program with code "${code}" not found.` });
    await removeStoredImage(current.imageRef);
    await Program.updateOne({ code }, { $unset: { image: 1, imageRef: 1, imageContentType: 1, imageUpdatedAt: 1 } });
    res.json({ success: true, message: 'Image removed.' });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /import-catalogue (Super Admin): creates any of the built-in catalogue programmes that do not exist yet.
 * Existing programmes (by code) are never changed.
 */
async function adminImportCatalogue(req, res) {
  try {
    const before = new Set((await Program.find({ code: { $in: CATALOGUE_PROGRAMS.map(p => p.code) } }).select('code -_id').lean()).map(p => p.code));
    await seedProgramCatalogue(Program);
    const created = CATALOGUE_PROGRAMS.filter(p => !before.has(p.code)).length;
    res.json({
      success: true,
      total: CATALOGUE_PROGRAMS.length,
      created,
      skipped: CATALOGUE_PROGRAMS.length - created
    });
  } catch (err) {
    console.error('Import catalogue failed:', err);
    res.status(500).json({ success: false, message: 'Could not import the programmes. Try again.' });
  }
}

router.post('/import-catalogue', requireRole(['SUPER_ADMIN']), adminImportCatalogue);
router.get('/', adminGetPrograms);
router.put('/:code/image', requireRole(['SUPER_ADMIN', 'ISSUER']), adminSetProgramImage);
router.delete('/:code/image', requireRole(['SUPER_ADMIN', 'ISSUER']), adminDeleteProgramImage);
router.post('/', requireRole(['SUPER_ADMIN', 'ISSUER']), adminCreateProgram);
router.patch('/:code', requireRole(['SUPER_ADMIN', 'ISSUER']), adminUpdateProgram);

module.exports = router;
module.exports.adminGetPrograms = adminGetPrograms;
module.exports.adminCreateProgram = adminCreateProgram;
module.exports.adminImportCatalogue = adminImportCatalogue;
module.exports.slugProgramCode = slugProgramCode;
module.exports.adminUpdateProgram = adminUpdateProgram;
