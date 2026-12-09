const express = require('express');
const router = express.Router();
const appointmentController = require('../controllers/appointmentController');
const { verifyToken } = require('../middleware/authMiddleware');
const validate = require('../middleware/validationMiddleware');
const schemas = require('../validators/appointmentSchemas');
const { authorize } = require('../middleware/authorize');
const { ACCESS_LEVELS } = require('../constants/roles');

// Modificar turnos y ver reportes: solo el personal. Un paciente lista sus turnos y puede reservar el suyo.
const staff = authorize(ACCESS_LEVELS.STAFF);

router.get('/next-free', verifyToken, appointmentController.getNextFreeSlot);
router.get('/next-free-batch', verifyToken, appointmentController.getFreeSlotsBatch);
router.get('/', verifyToken, appointmentController.getAppointments);
router.post('/', verifyToken, validate(schemas.createAppointment), appointmentController.createAppointment);
router.put('/:id', verifyToken, staff, appointmentController.updateAppointment);
router.put('/:id/status', verifyToken, staff, validate(schemas.updateStatus), appointmentController.updateStatus);
router.patch('/:id/type', verifyToken, staff, appointmentController.updateType);
router.post('/bulk-update-type', verifyToken, staff, appointmentController.bulkUpdateType);
router.delete('/:id', verifyToken, staff, appointmentController.deleteAppointment);

router.get('/stats', verifyToken, staff, appointmentController.getCalendarStats);

router.get('/month-report', verifyToken, staff, appointmentController.getMonthlyReport);

module.exports = router;
