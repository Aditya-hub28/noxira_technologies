const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const { errorHandler } = require('./middleware/errorHandler');

// Route imports
const authRoutes = require('./routes/authRoutes');
const intakeRoutes = require('./routes/intakeRoutes');
const participantRoutes = require('./routes/participantRoutes');
const templateRoutes = require('./routes/templateRoutes');
const certificateRoutes = require('./routes/certificateRoutes');
const verifyRoutes = require('./routes/verifyRoutes');
const distributionRoutes = require('./routes/distributionRoutes');
const auditRoutes = require('./routes/auditRoutes');
const programRoutes = require('./routes/programRoutes');
const adminProgramRoutes = require('./routes/adminProgramRoutes');
const adminApplicationRoutes = require('./routes/adminApplicationRoutes');
const adminOfferTemplateRoutes = require('./routes/adminOfferTemplateRoutes');
const adminLorTemplateRoutes = require('./routes/adminLorTemplateRoutes');
const offerDownloadRoutes = require('./routes/offerDownloadRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const adminSettingsRoutes = require('./routes/adminSettingsRoutes');
const adminTeamRoutes = require('./routes/adminTeamRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const adminReviewRoutes = require('./routes/adminReviewRoutes');

const app = express();

// Behind Render's proxy: use the real client address (rate limiting, audit log IPs).
app.set('trust proxy', 1);

// Security Middlewares
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

app.use(cors({
  origin: env.CORS_ORIGIN,
  credentials: true
}));

app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'NOXIRA Certificate Management API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Mount Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/intake', intakeRoutes);
app.use('/api/v1/participants', participantRoutes);
app.use('/api/v1/templates', templateRoutes);
app.use('/api/v1/certificates', certificateRoutes);
app.use('/api/v1/public', verifyRoutes);
app.use('/api/v1/distribution', distributionRoutes);
app.use('/api/v1/audit', auditRoutes);
app.use('/api/v1/programs', programRoutes);
app.use('/api/v1/admin/programs', adminProgramRoutes);
app.use('/api/v1/admin/applications', adminApplicationRoutes);
app.use('/api/v1/admin/batches', require('./routes/adminBatchRoutes'));
app.use('/api/v1/admin/offer-templates', adminOfferTemplateRoutes);
app.use('/api/v1/admin/lor-templates', adminLorTemplateRoutes);
app.use('/api/v1/offers', offerDownloadRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/admin/settings', adminSettingsRoutes);
app.use('/api/v1/admin/team', adminTeamRoutes);
app.use('/api/v1/reviews', reviewRoutes);
app.use('/api/v1/admin/reviews', adminReviewRoutes);

// Global Error Handler
app.use(errorHandler);

async function autoSeedIfEmpty() {
  if (env.NODE_ENV === 'production') {
    console.log('🔒 Production mode active: Auto-seeding disabled. Default admin and demo data will not be provisioned.');
    return;
  }

  const Admin = require('./models/Admin');
  const Program = require('./models/Program');
  const Template = require('./models/Template');
  const Participant = require('./models/Participant');

  const adminCount = await Admin.countDocuments();
  if (adminCount === 0) {
    console.log('⚡ Bootstrapping initial Super Admin & Demo Cohorts...');
    const crypto = require('crypto');
    const isCustomPass = Boolean(process.env.INITIAL_ADMIN_PASSWORD);
    const defaultPassword = process.env.INITIAL_ADMIN_PASSWORD || crypto.randomBytes(12).toString('hex');
    const hash = await Admin.hashPassword(defaultPassword);
    await Admin.create({
      name: 'Aditya Jha',
      email: 'admin@noxira.com',
      passwordHash: hash,
      role: 'SUPER_ADMIN',
      isActive: true
    });
    console.log('✅ Default Super Admin provisioned (admin@noxira.com)');
    if (!isCustomPass) {
      const secretFile = path.resolve(__dirname, '../../server/.initial_admin_secret');
      try {
        fs.writeFileSync(secretFile, `admin@noxira.com:${defaultPassword}\n`, { mode: 0o600 });
        console.log('🔒 Generated initial development Super Admin credentials saved to server/.initial_admin_secret (never logged to stdout).');
      } catch (writeErr) {
        console.log('🔒 Initial development Super Admin provisioned (configure INITIAL_ADMIN_PASSWORD in server/.env).');
      }
      console.log('💡 Tip: Set INITIAL_ADMIN_PASSWORD in server/.env to configure a static development password.');
    }

    const { seedProgramCatalogue } = require('./config/programsCatalogue');

    // Provision initial dev demo programs if not yet existing
    await Program.updateOne(
      { code: 'FS-DEV' },
      {
        $setOnInsert: {
          code: 'FS-DEV',
          title: 'Full Stack Web Development & Cloud Systems',
          description: 'Engineering track covering modern web architecture.',
          defaultBatch: 'BATCH-2026-Q4',
          defaultStartDate: new Date('2026-09-01'),
          defaultEndDate: new Date('2026-10-31'),
          category: 'Development',
          durationWeeks: 4,
          feeInr: 149,
          isActive: true
        }
      },
      { upsert: true }
    );
    await Program.updateOne(
      { code: 'AI-ENG' },
      {
        $setOnInsert: {
          code: 'AI-ENG',
          title: 'Applied Artificial Intelligence & LLM Engineering',
          description: 'Deep dive into LLM agent workflows, fine-tuning, and scalable neural architectures.',
          defaultBatch: 'BATCH-2026-Q4',
          defaultStartDate: new Date('2026-09-15'),
          defaultEndDate: new Date('2026-11-01'),
          category: 'AI & Data Science',
          durationWeeks: 4,
          feeInr: 149,
          isActive: true
        }
      },
      { upsert: true }
    );

    // Seed full 31-program catalogue additively and idempotently
    await seedProgramCatalogue(Program);

    await Template.create({
      title: 'Official NOXIRA Certificate Template v1',
      version: '1.0.0',
      orientation: 'LANDSCAPE',
      dimensions: { width: 842, height: 595 },
      branding: {
        organizationName: 'NOXIRA TECHNOLOGIES',
        organizationTagline: 'INNOVATION & EXCELLENCE IN DIGITAL ENGINEERING',
        primaryColor: '#0F172A',
        accentColor: '#D97706',
        textColor: '#1E293B'
      },
      signatory: {
        name: 'Aditya Jha',
        title: 'Managing Director & Lead Architect',
        organization: 'NOXIRA Technologies'
      },
      layout: {
        signatory: {
          name: 'Aditya Jha',
          title: 'Managing Director & Lead Architect',
          organization: 'NOXIRA Technologies'
        }
      },
      isActive: true
    });

    await Participant.create([
      {
        fullName: 'Aarav Sharma',
        normalizedName: 'aarav sharma',
        email: 'aarav.sharma@example.com',
        normalizedEmail: 'aarav.sharma@example.com',
        phone: '+91 98765 43210',
        programCode: 'FS-DEV',
        programTitle: 'Full Stack Web Development & Cloud Systems',
        batchId: 'BATCH-2026-Q4',
        source: 'WEBSITE',
        completionStatus: 'ELIGIBLE',
        completionEvidence: 'Verified 100% attendance & high-distinction capstone deployment.'
      },
      {
        fullName: 'Priya Sundaram',
        normalizedName: 'priya sundaram',
        email: 'priya.sundaram@example.com',
        normalizedEmail: 'priya.sundaram@example.com',
        phone: '+91 98765 43211',
        programCode: 'FS-DEV',
        programTitle: 'Full Stack Web Development & Cloud Systems',
        batchId: 'BATCH-2026-Q4',
        source: 'CSV_IMPORT',
        completionStatus: 'PENDING',
        completionEvidence: 'Project submitted, pending code review.'
      },
      {
        fullName: 'Prof. Dr. Christopher Bartholomew Montgomery-Fitzgerald',
        normalizedName: 'prof. dr. christopher bartholomew montgomery-fitzgerald',
        email: 'christopher.fitzgerald@example.com',
        normalizedEmail: 'christopher.fitzgerald@example.com',
        phone: '+91 98765 43212',
        programCode: 'FS-DEV',
        programTitle: 'Full Stack Web Development & Cloud Systems',
        batchId: 'BATCH-2026-Q4',
        source: 'CSV_IMPORT',
        completionStatus: 'ELIGIBLE',
        completionEvidence: 'Capstone verified. Test for long name font scaling.'
      }
    ]);

    console.log('✅ Demo programs, template, and initial candidates provisioned.');
  }

  const OfferLetterTemplate = require('./models/OfferLetterTemplate');
  const offerPdfService = require('./services/offerPdfService');
  const storageService = require('./services/storageService');

  const Certificate = require('./models/Certificate');
  const certCount = await Certificate.countDocuments();
  if (certCount === 0) {
    try {
      const { generateCertificatePdf } = require('./services/pdfService');
      const { generate128BitToken } = require('./services/qrService');

      const aarav = await Participant.findOne({ email: 'aarav.sharma@example.com' });
      const priya = await Participant.findOne({ email: 'priya.sundaram@example.com' });
      const christopher = await Participant.findOne({ email: 'christopher.fitzgerald@example.com' });
      const admin = await Admin.findOne({ email: 'admin@noxira.com' });

      if (aarav && admin) {
        const cert1No = 'NOX-2026-FSD-0001';
        const token1 = generate128BitToken();
        const pdf1 = await generateCertificatePdf({
          recipientName: aarav.fullName,
          programTitle: aarav.programTitle,
          startDate: new Date('2026-09-01'),
          endDate: new Date('2026-10-31'),
          issueDate: new Date('2026-11-01'),
          certificateNumber: cert1No,
          publicVerificationToken: token1,
          signatoryName: 'Aditya Jha',
          signatoryTitle: 'Managing Director & Lead Architect',
          isDraft: false
        });
        const file1 = await storageService.saveCertificateFile(cert1No, pdf1);
        await Certificate.create({
          certificateNumber: cert1No,
          publicVerificationToken: token1,
          completionAwardKey: 'DEMO-AWARD-KEY-1',
          participantId: aarav._id,
          programCode: aarav.programCode,
          programTitle: aarav.programTitle,
          batchId: aarav.batchId,
          renderedSnapshot: {
            recipientName: aarav.fullName,
            programTitle: aarav.programTitle,
            startDate: new Date('2026-09-01'),
            endDate: new Date('2026-10-31'),
            issueDate: new Date('2026-11-01'),
            authorizedSignatoryName: 'Aditya Jha',
            authorizedSignatoryTitle: 'Managing Director & Lead Architect',
            templateVersion: '1.0.0'
          },
          status: 'ISSUED',
          fileStorage: file1,
          approvedBy: admin._id
        });
      }

      if (priya && admin) {
        const cert2No = 'NOX-2026-AI-0002';
        const token2 = generate128BitToken();
        const pdf2 = await generateCertificatePdf({
          recipientName: priya.fullName,
          programTitle: 'Applied Artificial Intelligence & LLM Engineering',
          startDate: new Date('2026-09-15'),
          endDate: new Date('2026-11-01'),
          issueDate: new Date('2026-11-05'),
          certificateNumber: cert2No,
          publicVerificationToken: token2,
          signatoryName: 'Aditya Jha',
          signatoryTitle: 'Managing Director & Lead Architect',
          isDraft: false
        });
        const file2 = await storageService.saveCertificateFile(cert2No, pdf2);
        await Certificate.create({
          certificateNumber: cert2No,
          publicVerificationToken: token2,
          completionAwardKey: 'DEMO-AWARD-KEY-2',
          participantId: priya._id,
          programCode: 'AI-ENG',
          programTitle: 'Applied Artificial Intelligence & LLM Engineering',
          batchId: 'BATCH-2026-Q4',
          renderedSnapshot: {
            recipientName: priya.fullName,
            programTitle: 'Applied Artificial Intelligence & LLM Engineering',
            startDate: new Date('2026-09-15'),
            endDate: new Date('2026-11-01'),
            issueDate: new Date('2026-11-05'),
            authorizedSignatoryName: 'Aditya Jha',
            authorizedSignatoryTitle: 'Managing Director & Lead Architect',
            templateVersion: '1.0.0'
          },
          status: 'ISSUED',
          fileStorage: file2,
          approvedBy: admin._id
        });
      }

      if (christopher && admin) {
        const cert3No = 'NOX-2026-FSD-0003';
        const token3 = generate128BitToken();
        const pdf3 = await generateCertificatePdf({
          recipientName: christopher.fullName,
          programTitle: christopher.programTitle,
          startDate: new Date('2026-09-01'),
          endDate: new Date('2026-10-31'),
          issueDate: new Date('2026-11-01'),
          certificateNumber: cert3No,
          publicVerificationToken: token3,
          signatoryName: 'Aditya Jha',
          signatoryTitle: 'Managing Director & Lead Architect',
          isDraft: false
        });
        const file3 = await storageService.saveCertificateFile(cert3No, pdf3);
        await Certificate.create({
          certificateNumber: cert3No,
          publicVerificationToken: token3,
          completionAwardKey: 'DEMO-AWARD-KEY-3',
          participantId: christopher._id,
          programCode: christopher.programCode,
          programTitle: christopher.programTitle,
          batchId: christopher.batchId,
          renderedSnapshot: {
            recipientName: christopher.fullName,
            programTitle: christopher.programTitle,
            startDate: new Date('2026-09-01'),
            endDate: new Date('2026-10-31'),
            issueDate: new Date('2026-11-01'),
            authorizedSignatoryName: 'Aditya Jha',
            authorizedSignatoryTitle: 'Managing Director & Lead Architect',
            templateVersion: '1.0.0'
          },
          status: 'REVOKED',
          revocationReason: 'Credential revoked due to academic code of conduct review.',
          revokedAt: new Date(),
          revokedBy: admin._id,
          fileStorage: file3,
          approvedBy: admin._id
        });
      }
      console.log('🎓 Demo Certificates provisioned (NOX-2026-FSD-0001, NOX-2026-AI-0002, NOX-2026-FSD-0003).');
    } catch (certSeedErr) {
      console.error('Failed to seed demo certificates:', certSeedErr);
    }
  }

  const templateCount = await OfferLetterTemplate.countDocuments();
  if (templateCount === 0) {
    try {
      const samplePdfBuffer = await offerPdfService.generateSampleOfferTemplatePdf();
      const sampleSaved = await storageService.saveOfferTemplateFile(samplePdfBuffer, 'sample_offer_template_v1.pdf');
      const samplePath = sampleSaved.diskPath || String(sampleSaved);
      await OfferLetterTemplate.create({
        name: 'Built-in Sample Offer Template',
        version: 1,
        isSample: true,
        isActive: false,
        pdfStoragePath: samplePath,
        pdfSizeBytes: samplePdfBuffer.length,
        pageCount: 1,
        pageDimensions: [{ pageNumber: 1, width: 595.28, height: 841.89 }],
        fields: offerPdfService.DEFAULT_SAMPLE_FIELDS
      });
      console.log('📄 Built-in Sample Offer Template provisioned.');
    } catch (seedErr) {
      console.error('Failed to seed sample offer template:', seedErr);
    }
  }

  // Scoped development restore: keep the approved offer template available.
  //
  // Safety rules:
  // 1. Only bytes that hash to the approved SHA-256 are ever restored. The
  //    on-disk manifest is a hint, never proof: its claimed path and hash are
  //    verified against the actual file bytes before use, so a stale or
  //    tampered manifest cannot resurrect an outdated template.
  // 2. An admin's template selection is never overridden on startup. The
  //    approved template is auto-activated only when no template is active
  //    (e.g. a fresh database); otherwise it comes back as an inactive draft.
  const { identifyApprovedOffer, APPROVED_OFFER_NAME, APPROVED_OFFER_SHA256 } = require('./config/approvedOfferTemplate');
  const approvedSha = APPROVED_OFFER_SHA256;
  const existingApproved = await OfferLetterTemplate.findOne({ pdfSha256: approvedSha });
  if (!existingApproved) {
    const manifestPath = path.resolve(__dirname, '../storage/certificates/offer_templates/approved_template_manifest.json');
    const repoAssetPath = path.resolve(__dirname, 'assets/2-NOXIRA-approved-offer-background.pdf');

    // Authoritative source: the versioned repo asset, hash-verified.
    const loadFromRepoAsset = async () => {
      if (!fs.existsSync(repoAssetPath)) return null;
      try {
        const buf = fs.readFileSync(repoAssetPath);
        const recognized = identifyApprovedOffer(buf);
        if (!recognized.approved) return null;
        const validation = await offerPdfService.validateUploadedOfferPdf(buf);
        const savedStorage = await storageService.saveOfferTemplateFile(buf, 'template_approved_offer_4w.pdf');
        const savedPath = savedStorage.diskPath || String(savedStorage);
        return {
          name: APPROVED_OFFER_NAME,
          pdfSha256: recognized.sha256,
          pdfStoragePath: savedPath,
          pdfSizeBytes: buf.length,
          pageCount: validation.pageCount,
          pageDimensions: validation.pageDimensions,
          fields: recognized.fields
        };
      } catch (assetErr) {
        console.error('Failed to restore approved offer asset:', assetErr.message);
        return null;
      }
    };

    // Fallback: the manifest written at activation time, trusted only when the
    // file it points to still hashes to the approved SHA-256.
    const loadFromManifest = async () => {
      try {
        if (!fs.existsSync(manifestPath)) return null;
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (manifest.pdfSha256 !== approvedSha) return null;
        if (!manifest.pdfStoragePath || !(await storageService.storedFileExists(manifest.pdfStoragePath))) return null;
        const manifestBuf = await storageService.readStoredFile(manifest.pdfStoragePath);
        const recognized = identifyApprovedOffer(manifestBuf);
        if (!recognized.approved) return null;
        return {
          name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name : APPROVED_OFFER_NAME,
          pdfSha256: recognized.sha256,
          pdfStoragePath: manifest.pdfStoragePath,
          pdfSizeBytes: manifestBuf.length,
          pageCount: manifest.pageCount || 1,
          pageDimensions: manifest.pageDimensions || [{ pageNumber: 1, width: 594.96, height: 841.92 }],
          fields: recognized.fields
        };
      } catch (_) {
        return null;
      }
    };

    const templateDataToRestore = (await loadFromRepoAsset()) || (await loadFromManifest());

    if (templateDataToRestore) {
      try {
        const Admin = require('./models/Admin');
        const admin = await Admin.findOne({ email: 'admin@noxira.com' });
        // Preserve any active template the admin selected; only auto-activate
        // when nothing is active at all.
        const activeExists = await OfferLetterTemplate.exists({ isActive: true });
        const shouldActivate = !activeExists;
        const highestVer = await OfferLetterTemplate.findOne().sort({ version: -1 }).select('version').lean();
        await OfferLetterTemplate.create({
          name: templateDataToRestore.name,
          version: highestVer ? highestVer.version + 1 : 2,
          isSample: false,
          isActive: shouldActivate,
          pdfStoragePath: templateDataToRestore.pdfStoragePath,
          pdfSizeBytes: templateDataToRestore.pdfSizeBytes,
          pdfSha256: templateDataToRestore.pdfSha256,
          pageCount: templateDataToRestore.pageCount || 1,
          pageDimensions: templateDataToRestore.pageDimensions || [{ pageNumber: 1, width: 594.96, height: 841.92 }],
          fields: templateDataToRestore.fields,
          createdBy: admin ? admin._id : undefined,
          activatedAt: shouldActivate ? new Date() : undefined,
          activatedBy: shouldActivate && admin ? admin._id : undefined
        });
        console.log(shouldActivate
          ? '📄 Approved NOXIRA Offer Template durably restored and activated in development.'
          : '📄 Approved NOXIRA Offer Template restored as an inactive draft; existing active template selection preserved.');
      } catch (restoreErr) {
        console.error('Failed to provision approved offer template:', restoreErr.message);
      }
    }
  }

  const Application = require('./models/Application');
  const appCount = await Application.countDocuments();
  if (appCount === 0) {
    try {
      const { generateOfferForApplication } = require('./services/offerService');
      let demoPart = await Participant.findOne({ email: 'aarav.sharma@example.com' });
      if (!demoPart) {
        demoPart = await Participant.create({
          fullName: 'Aarav Sharma',
          normalizedName: 'aarav sharma',
          email: 'aarav.sharma@example.com',
          normalizedEmail: 'aarav.sharma@example.com',
          phone: '+919876543210',
          programCode: 'FS-DEV',
          programTitle: 'Full Stack Web Development',
          batchId: 'BATCH-2026-DEV',
          source: 'CSV_IMPORT'
        });
      }
      await Application.create({
        applicationId: 'NOX-2026-FSD-1001',
        participantId: demoPart._id,
        programCode: 'FS-DEV',
        programTitle: 'Full Stack Web Development',
        batchId: 'BATCH-2026-DEV',
        status: 'APPROVED',
        feeLocked: 149,
        feeAcknowledged: true
      });
      await generateOfferForApplication('NOX-2026-FSD-1001', { forceRegenerate: true });
      console.log('📄 Demo Offer Letter provisioned (NOX-2026-FSD-1001 / aarav.sharma@example.com).');
    } catch (demoAppErr) {
      console.error('Failed to seed demo application offer:', demoAppErr);
    }
  }
}

// Start Server
async function startServer() {
  await connectDB();
  await autoSeedIfEmpty();
  if (env.NODE_ENV === 'production') {
    require('./services/mailSummaryService').startMailSummaryScheduler();
  }
  const server = app.listen(env.PORT, () => {
    console.log(`✨ NOXIRA Certificate Engine running on port ${env.PORT} in ${env.NODE_ENV} mode`);
    console.log(`🔗 Public Verification Base: ${env.VERIFY_BASE_URL}`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer, autoSeedIfEmpty };
