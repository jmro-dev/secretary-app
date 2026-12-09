// Coberturas por paciente: quién paga (institución u obra social), cuánto y por cuántos turnos.
const express = require('express');
const router = express.Router();
const coverageController = require('../controllers/coverageController');
const { verifyToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/authorize');
const { ACCESS_LEVELS } = require('../constants/roles');

const staff = [verifyToken, authorize(ACCESS_LEVELS.MANAGE_FINANCE)];

router.get('/patient/:patientId', ...staff, coverageController.listByPatient);
router.post('/patient/:patientId', ...staff, coverageController.create);
router.put('/:id', ...staff, coverageController.update);
router.post('/:id/cancel', ...staff, coverageController.cancel);
router.post('/:id/reactivate', ...staff, coverageController.reactivate);
router.post('/:id/payments', ...staff, coverageController.registerPayment);

module.exports = router;
