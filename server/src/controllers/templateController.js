const path = require('path');
const Template = require('../models/Template');
const storageService = require('../services/storageService');
const { generateCertificatePdf } = require('../services/pdfService');

exports.getTemplates = async (req, res, next) => {
  try {
    let template = await Template.findOne({ isActive: true });
    if (!template) {
      template = await Template.create({
        title: 'Official NOXIRA Certificate Template',
        version: '1.0.0',
        signatory: {
          name: 'Aditya Jha',
          title: 'Managing Director & Lead Architect',
          organization: 'NOXIRA Technologies'
        },
        layout: {
          signatory: {
            name: 'Aditya Jha',
            title: 'Managing Director & Lead Architect'
          }
        },
        isActive: true
      });
    }
    res.json({ success: true, template });
  } catch (error) {
    next(error);
  }
};

exports.uploadBackground = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload an image file (PNG/JPG)' });
    }

    const ext = (path.extname(req.file.originalname) || '.png').toLowerCase();
    const filename = `template_bg_${Date.now()}${ext}`;

    // Stored on the active backend (local disk or R2), survives restarts either way.
    const savedRef = await storageService.saveTemplateImageFile(req.file.buffer, filename);

    let template = await Template.findOne({ isActive: true });
    if (!template) {
      template = new Template({ title: 'NOXIRA Custom Template', version: '1.1.0' });
    }

    // Clean up previous custom background file if exists
    if (template.backgroundAssetPath && template.backgroundAssetPath !== savedRef) {
      try {
        await storageService.deleteStoredFile(template.backgroundAssetPath);
      } catch (err) {
        // Non-blocking cleanup
      }
    }

    template.backgroundAssetPath = savedRef;
    template.useCustomBackground = true;
    await template.save();

    res.json({
      success: true,
      message: 'Background template uploaded successfully!',
      template
    });
  } catch (error) {
    next(error);
  }
};

exports.saveLayout = async (req, res, next) => {
  try {
    const { layout, signatory, useCustomBackground } = req.body;

    let template = await Template.findOne({ isActive: true });
    if (!template) {
      template = new Template({ title: 'NOXIRA Custom Template' });
    }

    // Safely extract plain object for existing layout
    const currentLayout = template.layout && typeof template.layout.toObject === 'function'
      ? template.layout.toObject()
      : (template.layout || {});

    if (layout && typeof layout === 'object') {
      const mergedLayout = { ...currentLayout };
      for (const [key, val] of Object.entries(layout)) {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          mergedLayout[key] = { ...(currentLayout[key] || {}), ...val };
        } else {
          mergedLayout[key] = val;
        }
      }
      template.layout = mergedLayout;
      template.markModified('layout');
    }

    if (signatory && typeof signatory === 'object') {
      const currentSig = template.signatory && typeof template.signatory.toObject === 'function'
        ? template.signatory.toObject()
        : (template.signatory || {});
      template.signatory = { ...currentSig, ...signatory };
      template.markModified('signatory');

      if (!template.layout) template.layout = {};
      const currentLayoutSig = (template.layout.signatory && typeof template.layout.signatory.toObject === 'function')
        ? template.layout.signatory.toObject()
        : (template.layout.signatory || {});
      template.layout.signatory = { ...currentLayoutSig, ...signatory };
      template.markModified('layout');
    }

    if (typeof useCustomBackground !== 'undefined') {
      template.useCustomBackground = Boolean(useCustomBackground);
    }

    await template.save();

    res.json({
      success: true,
      message: 'Template layout saved successfully!',
      template
    });
  } catch (error) {
    next(error);
  }
};

exports.resetToDefaultBorder = async (req, res, next) => {
  try {
    let template = await Template.findOne({ isActive: true });
    if (template) {
      if (template.backgroundAssetPath) {
        try {
          await storageService.deleteStoredFile(template.backgroundAssetPath);
        } catch (unlinkErr) {
          console.warn('Failed to delete old template background file:', unlinkErr.message);
        }
      }
      template.useCustomBackground = false;
      template.backgroundAssetPath = null;
      await template.save();
    }
    res.json({ success: true, message: 'Reset to official NOXIRA vector border template' });
  } catch (error) {
    next(error);
  }
};

exports.previewRender = async (req, res, next) => {
  try {
    const {
      recipientName = 'Aditya Narayan Jha',
      programTitle = 'Full Stack Digital Engineering & Cloud Architecture',
      startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      endDate = new Date(),
      signatoryName,
      signatoryTitle,
      customLayout = null,
      useCustomBackground = null
    } = req.body;

    const dummyCertNumber = 'NOX-2026-PREVIEW-0000';
    const dummyToken = 'preview_draft_token_00000000000000';

    const activeTemplate = await Template.findOne({ isActive: true });
    const bgPath = (useCustomBackground ?? activeTemplate?.useCustomBackground) ? activeTemplate?.backgroundAssetPath : null;

    const resolvedSignatory = (activeTemplate && (activeTemplate.signatory || activeTemplate.layout?.signatory)) || {
      name: 'Aditya Jha',
      title: 'Managing Director & Lead Architect'
    };

    const pdfBuffer = await generateCertificatePdf({
      recipientName,
      programTitle,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      issueDate: new Date(),
      certificateNumber: dummyCertNumber,
      publicVerificationToken: dummyToken,
      signatoryName: signatoryName || resolvedSignatory.name,
      signatoryTitle: signatoryTitle || resolvedSignatory.title,
      isDraft: true,
      backgroundImagePath: bgPath,
      customLayout: customLayout || activeTemplate?.layout
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="preview-certificate.pdf"');
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

// ---- Certificate Studio template list (parity with Offer / LOR studios) ----
const CertificateDesign = require('../models/CertificateDesign');
const AuditLog = require('../models/AuditLog');

const APPROVED_CERT_NAME = 'NOXIRA approved certificate';

async function liveTemplate() {
  let t = await Template.findOne({ isActive: true });
  if (!t) t = await Template.create({ title: 'Official NOXIRA Certificate Template', version: '1.0.0', isActive: true });
  return t;
}

function plainLayout(t) {
  if (!t || !t.layout) return null;
  return typeof t.layout.toObject === 'function' ? t.layout.toObject() : JSON.parse(JSON.stringify(t.layout));
}

async function nextDesignVersion() {
  const top = await CertificateDesign.findOne().sort({ version: -1 }).select('version').lean();
  return top ? top.version + 1 : 1;
}

exports.listDesigns = async (req, res, next) => {
  try {
    const designs = await CertificateDesign.find().sort({ createdAt: -1 }).lean();
    res.json({ success: true, designs });
  } catch (error) {
    next(error);
  }
};

exports.loadApprovedDesign = async (req, res, next) => {
  try {
    const existing = await CertificateDesign.findOne({ kind: 'approved' });
    if (existing) {
      return res.json({
        success: true,
        created: false,
        message: 'The approved certificate is already in the list. Select it, preview and activate.',
        design: existing
      });
    }
    const live = await liveTemplate();
    const design = await CertificateDesign.create({
      name: APPROVED_CERT_NAME,
      version: await nextDesignVersion(),
      kind: 'approved',
      // Truthful state: if no custom background is switched on, the approved design is what students get today.
      isActive: !live.useCustomBackground,
      createdBy: req.admin._id
    });
    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_UPLOADED',
      targetEntity: 'TEMPLATE',
      targetId: design._id,
      summary: `Loaded the approved certificate design as v${design.version}`
    });
    res.status(201).json({
      success: true,
      created: true,
      message: design.isActive
        ? 'Approved certificate added to the list. It is the design students already receive, so it shows as Active.'
        : 'Approved certificate added to the list as inactive. Preview it, then activate it yourself.',
      design
    });
  } catch (error) {
    next(error);
  }
};

exports.uploadDesign = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload an image file (PNG/JPG)' });
    }
    const ext = (path.extname(req.file.originalname) || '.png').toLowerCase();
    const savedRef = await storageService.saveTemplateImageFile(req.file.buffer, `template_bg_${Date.now()}${ext}`);
    const live = await liveTemplate();
    const name = String((req.body && req.body.name) || '').trim() || `Custom certificate ${new Date().toISOString().slice(0, 10)}`;
    const design = await CertificateDesign.create({
      name,
      version: await nextDesignVersion(),
      kind: 'custom',
      backgroundAssetPath: savedRef,
      layout: plainLayout(live),
      isActive: false,
      createdBy: req.admin._id
    });
    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_UPLOADED',
      targetEntity: 'TEMPLATE',
      targetId: design._id,
      summary: `Uploaded custom certificate background as draft v${design.version}`
    });
    res.status(201).json({
      success: true,
      message: 'Background uploaded as an inactive draft. Place the fields, preview, then activate it yourself.',
      design
    });
  } catch (error) {
    next(error);
  }
};

exports.updateDesign = async (req, res, next) => {
  try {
    const design = await CertificateDesign.findById(req.params.id);
    if (!design) return res.status(404).json({ success: false, message: 'Template not found' });
    if (design.kind === 'approved') {
      return res.status(400).json({ success: false, message: 'The approved certificate is read-only.' });
    }
    const { name, layout } = req.body || {};
    if (typeof name === 'string' && name.trim()) design.name = name.trim().slice(0, 120);
    if (layout && typeof layout === 'object') {
      design.layout = layout;
      design.markModified('layout');
    }
    await design.save();
    // If this entry is live, keep the live settings in step with the saved layout.
    if (design.isActive) {
      const live = await liveTemplate();
      live.layout = layout || live.layout;
      live.markModified('layout');
      await live.save();
    }
    res.json({ success: true, message: 'Layout saved.', design });
  } catch (error) {
    next(error);
  }
};

exports.getDesignImage = async (req, res, next) => {
  try {
    const design = await CertificateDesign.findById(req.params.id);
    if (!design || !design.backgroundAssetPath) return res.status(404).json({ success: false, message: 'No background for this template.' });
    if (!(await storageService.storedFileExists(design.backgroundAssetPath))) {
      return res.status(404).json({ success: false, message: 'Background file not found.' });
    }
    const buf = await storageService.readStoredFile(design.backgroundAssetPath);
    const isPng = /\.png$/i.test(String(design.backgroundAssetPath));
    res.setHeader('Content-Type', isPng ? 'image/png' : 'image/jpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (error) {
    next(error);
  }
};

exports.previewDesign = async (req, res, next) => {
  try {
    const design = await CertificateDesign.findById(req.params.id);
    if (!design) return res.status(404).json({ success: false, message: 'Template not found' });
    const live = await liveTemplate();
    const b = req.body || {};
    const sig = live.signatory || {};
    const isCustom = design.kind === 'custom';
    const pdfBuffer = await generateCertificatePdf({
      recipientName: b.recipientName || 'Aditya Narayan Jha',
      programTitle: b.programTitle || 'Full Stack Digital Engineering & Cloud Architecture',
      startDate: new Date(b.startDate || Date.now() - 30 * 24 * 60 * 60 * 1000),
      endDate: new Date(b.endDate || Date.now()),
      issueDate: new Date(),
      certificateNumber: 'NOX-2026-PREVIEW-0000',
      publicVerificationToken: 'preview_draft_token_00000000000000',
      signatoryName: b.signatoryName || sig.name || 'Aditya Jha',
      signatoryTitle: b.signatoryTitle || sig.title || 'Managing Director & Lead Architect',
      isDraft: true,
      backgroundImagePath: isCustom ? design.backgroundAssetPath : null,
      customLayout: isCustom ? (b.customLayout || design.layout || live.layout) : live.layout
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="preview-certificate.pdf"');
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

exports.activateDesign = async (req, res, next) => {
  try {
    if (!(req.body && req.body.confirmation)) {
      return res.status(400).json({ success: false, message: 'Explicit confirmation is required to activate a template.' });
    }
    const design = await CertificateDesign.findById(req.params.id);
    if (!design) return res.status(404).json({ success: false, message: 'Template not found' });
    const live = await liveTemplate();
    if (design.kind === 'approved') {
      live.useCustomBackground = false;
    } else {
      if (!design.backgroundAssetPath || !(await storageService.storedFileExists(design.backgroundAssetPath))) {
        return res.status(400).json({ success: false, message: 'The background file for this template is missing. Upload it again.' });
      }
      live.backgroundAssetPath = design.backgroundAssetPath;
      live.useCustomBackground = true;
      if (design.layout) {
        live.layout = design.layout;
        live.markModified('layout');
      }
    }
    await live.save();
    await CertificateDesign.updateMany({ isActive: true }, { $set: { isActive: false } });
    design.isActive = true;
    design.activatedAt = new Date();
    design.activatedBy = req.admin._id;
    await design.save();
    await AuditLog.create({
      actorId: req.admin._id,
      actorType: 'ADMIN',
      action: 'TEMPLATE_ACTIVATED',
      targetEntity: 'TEMPLATE',
      targetId: design._id,
      summary: `Activated certificate template "${design.name}" v${design.version}`
    });
    res.json({ success: true, message: `"${design.name}" is now active for new certificates.`, design });
  } catch (error) {
    next(error);
  }
};
