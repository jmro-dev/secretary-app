// Cola de pendientes de revisión (migración 42). Solo secretaría y administración.
const express = require('express');
const router = express.Router();
const reviewController = require('../controllers/reviewController');
const { verifyToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/authorize');
const { ACCESS_LEVELS } = require('../constants/roles');

router.get('/summary', verifyToken, authorize(ACCESS_LEVELS.MANAGE_CORE_DATA), reviewController.getSummary);
router.get('/', verifyToken, authorize(ACCESS_LEVELS.MANAGE_CORE_DATA), reviewController.listOpen);
router.put('/:id/resolve', verifyToken, authorize(ACCESS_LEVELS.MANAGE_CORE_DATA), reviewController.resolve);

module.exports = router;
