const fs = require('fs');
const LorTemplate = require('../models/LorTemplate');
const AuditLog = require('../models/AuditLog');
const storageService = require('../services/storageService');
const lorPdfService = require('../services/lorPdfService');

/**
 * List all LOR templates.
 */
exports.getTemplates = async (req, res, next) => {
  try {
    const templates = await LorTemplate.find()
      .sort({ createdAt: -1 })
      .populate('createdBy', 'fullName email')
      .populate('activatedBy', 'fullName email')
      .lean();

    res.json({
      success: true,
      templates
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get single LOR template with full field definitions.
 */
exports.getTemplateDetail = async (req, res, next) => {
  try {
    const { id } = req.params;
    const template = await LorTemplate.findById(id)
      .populate('createdBy', 'fullName email')
      .populate('activatedBy', 'fullName email')
      .lean();

    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    res.json({
      success: true,
      template
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload a custom PDF LOR template.
 */
exports.uploadTemplate = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No PDF file uploaded. Please upload a template PDF.'
      });
    }

    const { name } = req.body;
    const cleanName = (name || req.file.originalname || 'Custom LOR Template').trim();

    // PDF, PNG or JPG; images are converted to a one-page PDF.
    const normalized = await lorPdfService.normalizeLorTemplateUpload(req.file.buffer);
    const validation = normalized;
    const crypto = require('crypto');
    const sha256 = crypto.createHash('sha256').update(normalized.pdfBuffer).digest('hex');

    const baseName = req.file.originalname.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9.-]/g, '_');
    const filename = `lor_template_v${Date.now()}_${baseName}.pdf`;
    const savedStorage = await storageService.saveLorTemplateFile(normalized.pdfBuffer, filename);
    const savedPath = savedStorage.diskPath || String(savedStorage);

    const highestVer = await LorTemplate.findOne().sort({ version: -1 }).select('version').lean();
    const nextVersion = highestVer ? highestVer.version + 1 : 1;
    const initialFields = lorPdfService.DEFAULT_LOR_FIELDS.map((f) => ({ ...f }));

    const template = new LorTemplate({
      name: cleanName,
      version: nextVersion,
      isSample: false,
      isActive: false, // Uploaded as inactive draft
      pdfStoragePath: savedPath,
      pdfSizeBytes: normalized.pdfBuffer.length,
      pdfSha256: sha256,
      pageCount: validation.pageCount,
      pageDimensions: validation.pageDimensions,
      fields: initialFields,
      createdBy: req.admin._id
    });

    await template.save();

    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_UPLOADED',
      targetEntity: 'LOR_TEMPLATE',
      targetId: template._id,
      summary: `Uploaded custom template "${cleanName}" v${nextVersion} (${validation.pageCount} pages)`
    });

    res.status(201).json({
      success: true,
      message: `LOR template v${nextVersion} uploaded as draft. Place the fields, preview, then activate.`,
      template
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Validates the fields array for offer template layout updates.
 */
function validateTemplateFields(fields, pageCount, pageDimensions = []) {
  if (!Array.isArray(fields)) {
    return 'fields must be an array of field mappings.';
  }
  const allowedAlignments = ['left', 'center', 'right'];

  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f || typeof f !== 'object') {
      return `Field at index ${i} is invalid.`;
    }
    const fieldId = f.id ? String(f.id).trim() : '';
    if (!fieldId) {
      return `Field at index ${i} is missing required property "id".`;
    }
    const label = f.label ? String(f.label).trim() : '';
    if (!label) {
      return `Field "${fieldId}" is missing required property "label".`;
    }
    const page = Number(f.page);
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      return `Field "${label}" (${fieldId}) has invalid page ${f.page}. Must be an integer between 1 and ${pageCount}.`;
    }

    // Page dimensions for this page
    const pDim = (pageDimensions && pageDimensions[page - 1]) || { width: 595.28, height: 841.89 };
    const maxWidthLimit = pDim.width || 595.28;
    const maxHeightLimit = pDim.height || 841.89;

    if (typeof f.x !== 'number' || !Number.isFinite(f.x) || f.x < 0 || f.x > maxWidthLimit) {
      return `Field "${label}" (${fieldId}) has invalid X coordinate ${f.x}. Must be a finite number between 0 and ${maxWidthLimit} pt.`;
    }
    if (typeof f.y !== 'number' || !Number.isFinite(f.y) || f.y < 0 || f.y > maxHeightLimit) {
      return `Field "${label}" (${fieldId}) has invalid Y coordinate ${f.y}. Must be a finite number between 0 and ${maxHeightLimit} pt.`;
    }
    if (f.fontSize !== undefined && f.fontSize !== null) {
      if (typeof f.fontSize !== 'number' || !Number.isFinite(f.fontSize) || f.fontSize < 4 || f.fontSize > 72) {
        return `Field "${label}" (${fieldId}) has invalid fontSize ${f.fontSize}. Must be between 4 and 72 pt.`;
      }
    }
    if (f.maxWidth !== undefined && f.maxWidth !== null) {
      if (typeof f.maxWidth !== 'number' || !Number.isFinite(f.maxWidth) || f.maxWidth < 10 || f.maxWidth > maxWidthLimit) {
        return `Field "${label}" (${fieldId}) has invalid maxWidth ${f.maxWidth}. Must be between 10 and ${maxWidthLimit} pt.`;
      }
    }
    if (f.alignment && !allowedAlignments.includes(f.alignment)) {
      return `Field "${label}" (${fieldId}) has invalid alignment "${f.alignment}". Must be one of: ${allowedAlignments.join(', ')}.`;
    }
  }
  return null;
}

/**
 * Update field coordinate mappings on a template.
 * Enforces immutable versions: active templates cannot be modified in place;
 * editing an active template automatically branches a new draft version.
 */
exports.updateTemplate = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, fields, saveAsNewVersion } = req.body;

    const template = await LorTemplate.findById(id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    if (template.isSample || template.isBuiltin) {
      return res.status(400).json({
        success: false,
        message: 'The built-in template is read-only and cannot be modified.'
      });
    }

    if (fields !== undefined) {
      const fieldValidationError = validateTemplateFields(fields, template.pageCount || 1, template.pageDimensions || []);
      if (fieldValidationError) {
        return res.status(400).json({
          success: false,
          message: fieldValidationError
        });
      }
    }

    // Immutable versions: If active or explicitly requested, create new draft version
    if (template.isActive || saveAsNewVersion) {
      const highestVer = await LorTemplate.findOne().sort({ version: -1 }).select('version').lean();
      const nextVersion = highestVer ? highestVer.version + 1 : template.version + 1;

      const newDraft = new LorTemplate({
        name: (name || template.name).trim(),
        version: nextVersion,
        isSample: false,
        isActive: false, // New version starts as draft
        pdfStoragePath: template.pdfStoragePath,
        pdfSizeBytes: template.pdfSizeBytes,
        pdfSha256: template.pdfSha256,
        pageCount: template.pageCount,
        pageDimensions: template.pageDimensions,
        fields: Array.isArray(fields) ? fields : template.fields,
        createdBy: req.admin._id
      });

      await newDraft.save();

      await AuditLog.create({
        actorId: req.admin._id,
        actorType: 'ADMIN',
        action: 'TEMPLATE_VERSION_CREATED',
        targetEntity: 'LOR_TEMPLATE',
        targetId: newDraft._id,
        summary: `Created new draft template v${nextVersion} branched from v${template.version}`
      });

      return res.status(201).json({
        success: true,
        message: `Active template v${template.version} is immutable. Created new draft version v${nextVersion}.`,
        template: newDraft,
        isNewVersion: true
      });
    }

    // Non-active draft template can be updated in place
    if (name) {
      template.name = name.trim();
    }

    if (Array.isArray(fields)) {
      template.fields = fields;
    }

    await template.save();

    res.json({
      success: true,
      message: 'Template draft updated successfully.',
      template,
      isNewVersion: false
    });
  } catch (error) {
    next(error);
  }
};

const APPROVED_LOR_NAME = 'NOXIRA approved LOR (built-in)';

/**
 * Super Admin: add the approved built-in NOXIRA letter to the template list as an INACTIVE entry.
 * Activating it makes issuance use the built-in letter (full text) and switches off any custom template.
 * Safe to call twice (never adds a second copy).
 */
exports.loadApprovedTemplate = async (req, res, next) => {
  try {
    const existing = await LorTemplate.findOne({ isBuiltin: true });
    if (existing) {
      return res.json({
        success: true,
        created: false,
        message: 'The approved LOR is already in the list. Select it, preview and activate.',
        template: existing
      });
    }
    const path = require('path');
    const assetPath = path.resolve(__dirname, '../../assets/lor/lor-standard-template.pdf');
    if (!fs.existsSync(assetPath)) {
      return res.status(500).json({ success: false, message: 'The approved LOR design file is missing from this deployment.' });
    }
    const buffer = fs.readFileSync(assetPath);
    const validation = await require('../services/offerPdfService').validateUploadedOfferPdf(buffer);
    const saved = await storageService.saveLorTemplateFile(buffer, `template_v${Date.now()}_approved_lor.pdf`);
    const savedPath = saved.diskPath || String(saved);
    const highest = await LorTemplate.findOne().sort({ version: -1 }).select('version').lean();
    const nextVersion = highest ? highest.version + 1 : 1;
    const wanted = ['studentName', 'programTitle', 'issueDate'];
    const fields = lorPdfService.DEFAULT_LOR_FIELDS.filter((f) => wanted.includes(f.id));

    const template = await LorTemplate.create({
      name: APPROVED_LOR_NAME,
      version: nextVersion,
      isSample: false,
      isBuiltin: true,
      isActive: false,
      pdfStoragePath: savedPath,
      pdfSizeBytes: buffer.length,
      pdfSha256: saved.sha256Checksum || '',
      pageCount: validation.pageCount,
      pageDimensions: validation.pageDimensions,
      fields,
      createdBy: req.admin._id
    });

    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_UPLOADED',
      targetEntity: 'LOR_TEMPLATE',
      targetId: template._id,
      summary: `Loaded the approved built-in LOR as draft v${nextVersion}`
    });

    res.status(201).json({
      success: true,
      created: true,
      message: 'Approved LOR added to the list as an inactive entry. Preview it, then activate it yourself.',
      template
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Preview render the template using synthetic test data.
 */
exports.previewTemplate = async (req, res, next) => {
  try {
    const { id } = req.params;
    const template = await LorTemplate.findById(id);

    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }
    if (template.isBuiltin) return exports.previewBuiltin(req, res, next);

    // Allow overriding fields temporarily for preview
    const customFields = req.body && Array.isArray(req.body.fields) ? req.body.fields : template.fields;
    const effectiveTemplate = {
      ...template.toObject(),
      fields: customFields
    };

    const previewData = {
      studentName: 'Alex Doe',
      email: 'alex.doe@example.com',
      phone: '+91 98765 43210',
      programTitle: 'Full-Stack Web Development',
      code: 'FS-DEV',
      batchId: 'BATCH-2026-Q1',
      durationWeeks: 4,
      feeLocked: 149,
      startDate: new Date('2026-12-10T12:00:00+05:30'),
      endDate: new Date('2027-01-06T12:00:00+05:30'),
      certificateNumber: 'NOX-2026-FSD-0001',
      studentEmail: 'alex.doe@example.com',
      issueDate: new Date()
    };

    const renderedPdf = await lorPdfService.renderLorPdf(effectiveTemplate, previewData, {
      isSample: true, // Always apply watermark for preview
      isWatermarked: true
    });

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="preview_${template.version}.pdf"`,
      'Content-Length': renderedPdf.length
    });

    res.send(renderedPdf);
  } catch (error) {
    next(error);
  }
};

/**
 * Preview of the built-in NOXIRA letter (the one sent when no custom template is active), with sample data.
 */
exports.previewBuiltin = async (req, res, next) => {
  try {
    const lorLetterService = require('../services/lorLetterService');
    const pdf = await lorLetterService.renderStandardLor({
      studentName: 'Alex Doe',
      programTitle: 'Full Stack Web Development',
      gender: '',
      applicationId: 'NOX-2026-FSD-0001',
      certificateNumber: 'NOX-2026-FSD-0001',
      startDate: new Date('2026-12-10T12:00:00+05:30'),
      endDate: new Date('2027-01-07T12:00:00+05:30'),
      issueDate: new Date(),
      durationWeeks: 4
    });
    const buf = Buffer.from(pdf);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="builtin_lor_preview.pdf"',
      'Content-Length': buf.length
    });
    res.send(buf);
  } catch (error) {
    next(error);
  }
};

/**
 * Explicitly activate a template for live issuance.
 * Sample template CANNOT be activated for live issuance.
 */
exports.activateTemplate = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { confirmation } = req.body;

    if (!confirmation) {
      return res.status(400).json({
        success: false,
        message: 'Explicit confirmation is required to activate a template.'
      });
    }

    const template = await LorTemplate.findById(id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    if (template.isSample) {
      return res.status(400).json({
        success: false,
        message: 'The built-in sample template cannot be activated for live candidate issuance.'
      });
    }

    // Validate that required fields exist in field mappings
    const requiredFieldIds = ['studentName', 'programTitle', 'issueDate'];
    const configuredFieldIds = (template.fields || []).map((f) => f.id);

    for (const reqId of requiredFieldIds) {
      if (!configuredFieldIds.includes(reqId)) {
        return res.status(400).json({
          success: false,
          message: `Cannot activate template: missing required dynamic field mapping "${reqId}".`
        });
      }
    }

    // Atomically deactivate any other active template
    await LorTemplate.updateMany({ isActive: true }, { $set: { isActive: false } });

    template.isActive = true;
    template.activatedAt = new Date();
    template.activatedBy = req.admin._id;
    await template.save();

    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_ACTIVATED',
      targetEntity: 'LOR_TEMPLATE',
      targetId: template._id,
      summary: `Activated LOR template "${template.name}" v${template.version}`
    });

    res.json({
      success: true,
      message: `Template "${template.name}" v${template.version} is now active for all new LORs.`,
      template
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Stream/send stored template PDF bytes inline.
 * Requires admin authentication (handled by router middleware).
 */
exports.getTemplatePdf = async (req, res, next) => {
  try {
    const { id } = req.params;
    const template = await LorTemplate.findById(id);
    if (!template) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }

    let pdfBuffer = null;
    if (template.pdfStoragePath && (await storageService.storedFileExists(template.pdfStoragePath))) {
      pdfBuffer = await storageService.readStoredFile(template.pdfStoragePath);
    } else if (template.isSample) {
      pdfBuffer = await lorPdfService.generateSampleLorTemplatePdf();
    }

    if (!pdfBuffer || pdfBuffer.length === 0) {
      return res.status(404).json({ success: false, message: 'Template PDF file not found on disk.' });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="template.pdf"');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * Field ids an LOR template can use (for the studio's field picker).
 */
exports.getFieldCatalog = async (req, res) => {
  res.json({ success: true, fields: lorPdfService.LOR_FIELD_CATALOG });
};
