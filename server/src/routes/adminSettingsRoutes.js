const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const { getAdminGoogleForm1, updateGoogleForm1, getAdminWhatsapp, updateWhatsapp, getAdminContactNumbers, updateContactNumbers, getAdminWhatsappGroup, updateWhatsappGroup } = require('../controllers/settingsController');

router.use(requireAuth);
router.use(requireRole(['SUPER_ADMIN']));

router.get('/google-form-1', getAdminGoogleForm1);
router.put('/google-form-1', updateGoogleForm1);
router.get('/whatsapp', getAdminWhatsapp);
router.put('/whatsapp', updateWhatsapp);
router.get('/whatsapp-group', getAdminWhatsappGroup);
router.put('/whatsapp-group', updateWhatsappGroup);
router.get('/contact-numbers', getAdminContactNumbers);
router.put('/contact-numbers', updateContactNumbers);

module.exports = router;
