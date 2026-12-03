const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const { loginRateLimiter } = require('../middleware/rateLimiter');
const team = require('../controllers/adminTeamController');

// Only SUPER_ADMIN can see or change anything about admin accounts.
// ISSUER and VIEWER accounts get 403 on every route here, including "me".
router.use(requireAuth);
router.use(requireRole(['SUPER_ADMIN']));

router.get('/', team.listAdmins);
router.post('/', team.createAdmin);
router.patch('/me/credentials', loginRateLimiter, team.changeOwnCredentials);
router.patch('/:id', team.updateAdmin);
router.delete('/:id', team.deleteAdmin);

module.exports = router;
