const express = require('express');
const router = express.Router();
const profileController = require('../controllers/user/profileController');
const patientManagementController = require('../controllers/user/patientManagementController');
const doctorManagementController = require('../controllers/user/doctorManagementController');
const userAccountController = require('../controllers/user/userAccountController');
const reminderController = require('../controllers/user/reminderController');
const userStatsController = require('../controllers/user/userStatsController');

const { verifyToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/authorize');
const { ACCESS_LEVELS } = require('../constants/roles');

router.get('/profile', verifyToken, profileController.getProfile);
router.put('/profile', verifyToken, profileController.updateProfile);

// Specific patient details (for doctors/secretaries)
router.get('/patients/:id', verifyToken, authorize(ACCESS_LEVELS.STAFF), patientManagementController.getPatientDetails);
router.put('/patients/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_PATIENTS), patientManagementController.updatePatientDetails);
router.put('/patients/:id/toggle-new', verifyToken, authorize(ACCESS_LEVELS.MANAGE_PATIENTS), patientManagementController.toggleNewPatientStatus);

// Listados: solo el personal (un paciente logueado veía médicos con CBU y DNI, y todos los pacientes)
router.get('/doctors', verifyToken, authorize(ACCESS_LEVELS.STAFF), doctorManagementController.getAllDoctors);
router.put('/doctors/:id', verifyToken, authorize(ACCESS_LEVELS.STAFF), doctorManagementController.updateDoctor);
router.get('/patients', verifyToken, authorize(ACCESS_LEVELS.STAFF), patientManagementController.getAllPatients);
router.get('/reminders', verifyToken, authorize(ACCESS_LEVELS.STAFF), reminderController.getReminders);
router.post('/reminders/complete', verifyToken, authorize(ACCESS_LEVELS.STAFF), reminderController.completeReminder);
router.get('/stats', verifyToken, authorize(ACCESS_LEVELS.STAFF), userStatsController.getStats);
router.get('/patients/stats/new', verifyToken, authorize(ACCESS_LEVELS.STAFF), patientManagementController.getNewPatientStats);

// Admin routes
router.get('/admin/users', verifyToken, authorize(ACCESS_LEVELS.MANAGE_USERS), userAccountController.getUsersForAdmin);
router.post('/admin/reset-password/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_USERS), userAccountController.adminResetPassword);
router.post('/admin/users', verifyToken, authorize(ACCESS_LEVELS.MANAGE_USERS), userAccountController.createUser);
router.put('/admin/users/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_USERS), userAccountController.updateUser);
router.delete('/admin/users/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_USERS), userAccountController.deleteUser);

module.exports = router;
