const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { verifyToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/authorize');
const { ACCESS_LEVELS } = require('../constants/roles');

const multer = require('multer');
const path = require('path');

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// Consolidated Transactions
router.get('/pricing', verifyToken, financeController.getPricing);
router.post('/transactions', verifyToken, upload.single('proof'), financeController.createTransaction);
router.get('/transactions', verifyToken, financeController.getTransactions); // View logic handles roles
router.post('/transactions/close', verifyToken, financeController.closeCashBox);
router.put('/transactions/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_FINANCE), financeController.updateTransaction);
router.delete('/transactions/:id', verifyToken, authorize(ACCESS_LEVELS.MANAGE_FINANCE), financeController.deleteTransaction);
router.post('/pay-debt', verifyToken, financeController.payDebt);
router.post('/pay-institution-debt', verifyToken, financeController.payInstitutionDebt);
// "Pagar" desde el turno: saldo del paciente y pago (migración 45)
router.get('/appointments/:id/balance', verifyToken, financeController.getAppointmentBalance);
router.post('/appointments/:id/pay', verifyToken, financeController.payAppointment);
router.post('/appointments/:id/generate-debt', verifyToken, authorize(ACCESS_LEVELS.STAFF), financeController.generateAppointmentDebt);
router.get('/requests/:id/balance', verifyToken, authorize(ACCESS_LEVELS.STAFF), financeController.getRequestBalance);
router.post('/requests/:id/pay', verifyToken, authorize(ACCESS_LEVELS.STAFF), financeController.payRequest);
router.post('/requests/:id/generate-debt', verifyToken, authorize(ACCESS_LEVELS.STAFF), financeController.generateRequestDebt);
router.get('/stats', verifyToken, authorize(ACCESS_LEVELS.MANAGE_FINANCE), financeController.getStats);
// Caja, cierres, resumen y movimientos: cálculos en la base (migraciones 46 y 47)
const manageFinance = [verifyToken, authorize(ACCESS_LEVELS.MANAGE_FINANCE)];
router.get('/cash', ...manageFinance, financeController.getCashBox);
router.get('/cash/reminder', ...manageFinance, financeController.getCashReminder);
router.get('/summary', ...manageFinance, financeController.getSummary);
router.get('/ledger', ...manageFinance, financeController.getLedger);
router.post('/cash/close', ...manageFinance, financeController.closeCashUntil);
router.post('/cash/deliver', ...manageFinance, financeController.deliverCash);
router.post('/transactions/:id/void', ...manageFinance, financeController.voidTransaction);

module.exports = router;
