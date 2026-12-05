const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const adminBatchController = require('../controllers/adminBatchController');

router.post('/', requireAuth, adminBatchController.createBatch);
router.get('/', requireAuth, adminBatchController.listBatches);

module.exports = router;
