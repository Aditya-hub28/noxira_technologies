const express = require('express');
const router = express.Router();
const multer = require('multer');
const adminLorTemplateController = require('../controllers/adminLorTemplateController');
const { requireAuth, requireRole } = require('../middleware/auth');

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (/\.(pdf|png|jpe?g)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, PNG or JPG files are allowed for LOR templates.'), false);
    }
  }
});

router.use(requireAuth);

router.get('/fields', adminLorTemplateController.getFieldCatalog);
router.get('/', adminLorTemplateController.getTemplates);
router.get('/builtin/preview', adminLorTemplateController.previewBuiltin);
router.get('/:id', adminLorTemplateController.getTemplateDetail);
router.get('/:id/pdf', adminLorTemplateController.getTemplatePdf);
router.post('/load-approved', requireRole(['SUPER_ADMIN']), adminLorTemplateController.loadApprovedTemplate);
router.post('/upload', pdfUpload.single('templatePdf'), adminLorTemplateController.uploadTemplate);
router.put('/:id', adminLorTemplateController.updateTemplate);
router.post('/:id/preview', adminLorTemplateController.previewTemplate);
router.post('/:id/activate', adminLorTemplateController.activateTemplate);

module.exports = router;
