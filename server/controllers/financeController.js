const { logAction } = require('../utils/audit');
const { formatLocalSQL } = require('../utils/dateUtils');
const statsService = require('../services/finance/statsService');
const financeService = require('../services/finance/financeService');
const transactionRepository = require('../repositories/transactionRepository');
const { pool } = require('../db');

/**
 * financeController
 * Handles HTTP requests for financial operations.
 * All business logic is delegated to financeService.
 */

// Errores con statusCode (ValidationError, NotFoundError) van con su mensaje; el resto, 500.
const sendError = (res, err, context) => {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) console.error(`[FinanceController] Error in ${context}:`, err);
    res.status(statusCode).json({ error: statusCode >= 500 ? 'No se pudo registrar el pago.' : err.message });
};

// Reglas de la base para transactions (migración 48): CHECK (errno 4025) y trigger que no deja
// borrar lo registrado (SQLSTATE 45000). Se devuelven como 400 con un mensaje para la secretaría.
const RULE_MESSAGES = {
    chk_transactions_amount: 'El monto no puede ser negativo.',
    chk_transactions_status: 'El estado del movimiento no es válido.',
    chk_transactions_method: 'El medio de pago no es válido.',
    chk_transactions_type: 'El tipo de movimiento no es válido.',
    chk_transactions_withdrawal: 'Una entrega tiene que registrarse como entrega.'
};
const dbRuleMessage = (err) => {
    if (!err) return null;
    if (err.sqlState === '45000') return err.text || err.sqlMessage || null;
    if (err.errno === 4025) {
        const text = String(err.sqlMessage || err.text || '');
        const name = Object.keys(RULE_MESSAGES).find(k => text.includes(k));
        return name ? RULE_MESSAGES[name] : 'El dato no cumple las reglas de la base.';
    }
    return null;
};

exports.getPricing = async (req, res) => {
    try {
        const { doctor_id, patient_id, service_type, appointment_id } = req.query;
        if (!doctor_id && !appointment_id) return res.status(400).send("Doctor ID required");
        // institution_id: sin el parámetro = la del paciente; 'none' o '' = sin institución.
        let institutionId;
        if (req.query.institution_id !== undefined) {
            const raw = String(req.query.institution_id);
            institutionId = (raw === '' || raw === 'none' || raw === 'null') ? null : Number(raw);
        }
        // Desde un turno (consulta presencial o virtual) manda el turno: su reparto real o su fecha.
        const fromAppointment = appointment_id && (!service_type || ['consultation', 'virtual_consultation'].includes(service_type));
        const result = fromAppointment
            ? await financeService.getAppointmentPricing(appointment_id)
            : await financeService.getPricing(doctor_id, patient_id, service_type, institutionId);
        // price = lo que paga el paciente (lo que el formulario propone cobrar); total = precio del servicio.
        res.json({
            price: result.patientShare.toFixed(2),
            total: result.price.toFixed(2),
            coverage_share: result.coverageShare.toFixed(2),
            payers: result.payers,
            explanation: result.explanation
        });
    } catch (err) {
        if (err.status === 404) return res.status(404).json({ error: err.message });
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.createTransaction = async (req, res) => {
    try {
        const data = { ...req.body };
        // Los cobros de un turno van por "Pagar" en el turno (la base controla que no se cobre de más
        // ni dos veces). Este camino borraba la deuda y registraba cualquier monto.
        if (data.appointment_id) {
            return res.status(400).json({ error: 'Los cobros de un turno se registran con "Pagar" en el turno.' });
        }
        // Igual con los pedidos: se cobran con "Cobrar" en el pedido (migración 59).
        if (data.request_id) {
            return res.status(400).json({ error: 'Los cobros de un pedido se registran con "Cobrar" en el pedido.' });
        }
        if (req.file) data.proof_file = `/uploads/${req.file.filename}`;
        if (data.payments && typeof data.payments === 'string') {
            try { data.payments = JSON.parse(data.payments); } catch (e) { }
        }
        const insertId = await financeService.createTransaction(data, req.user?.user_id);
        logAction(req, 'FINANCE_CREATE', `Created transaction: ${data.description}`);
        res.status(201).json({ message: "Transaction created successfully", id: insertId });
    } catch (err) {
        if (err.message.includes("Doctor ID is required")) {
            return res.status(400).send(err.message);
        }
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).json({ error: ruleMsg });
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.getTransactions = async (req, res) => {
    try {
        let { doctor_id } = req.query;
        if (doctor_id === 'all' || !doctor_id) doctor_id = null;
        const rows = await financeService.getTransactions(req.user, { ...req.query, doctor_id });
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.getStats = async (req, res) => {
    try {
        let { doctor_id } = req.query;
        if (doctor_id === 'all' || !doctor_id) doctor_id = null;
        const stats = await statsService.getDetailedStats(doctor_id);
        const result = [
            { type: 'cash', today: stats.todayCash, month: stats.monthCash, year: stats.yearCash },
            { type: 'transfer', today: stats.todayTransfer, month: stats.monthTransfer, year: stats.yearTransfer },
            { type: 'withdrawal', today: stats.todayWithdrawal, month: stats.monthWithdrawal, year: stats.yearWithdrawal },
            { type: 'expenses', today: stats.expenseToday, month: stats.expenseMonth, year: stats.expenseYear },
            { type: 'appointments', today: stats.appointments.today, month: stats.appointments.month, year: stats.appointments.year, debt: stats.appointments.debt },
            { type: 'prescriptions', today: stats.prescriptions.today, month: stats.prescriptions.month, year: stats.prescriptions.year, debt: stats.prescriptions.month?.debt },
            { type: 'licenses', today: stats.licenses.today, month: stats.licenses.month, year: stats.licenses.year, debt: stats.licenses.month?.debt },
            { type: 'certificates', today: stats.certificates.today, month: stats.certificates.month, year: stats.certificates.year, debt: stats.certificates.month?.debt },
            { type: 'pending_debt', total: stats.totalDebt },
            {
                type: 'cash_balance',
                today: stats.todayCash - Number(stats.todayWithdrawalCash || 0) - (stats.expenseTodayCash || 0),
                month: stats.monthCash - Number(stats.monthCashWithdrawal || 0) - (stats.expenseMonthCash || 0),
                year: stats.yearCash - Number(stats.yearWithdrawalCash || 0) - (stats.expenseYearCash || 0)
            },
            {
                type: 'transfer_balance',
                today: stats.todayTransfer - Number(stats.todayWithdrawalTransfer || 0) - (stats.expenseTodayTransfer || 0),
                month: stats.monthTransfer - Number(stats.monthTransferWithdrawal || 0) - (stats.expenseMonthTransfer || 0),
                year: stats.yearTransfer - Number(stats.yearWithdrawalTransfer || 0) - (stats.expenseYearTransfer || 0)
            },
            {
                type: 'total_net',
                today: (stats.todayCash + stats.todayTransfer) - stats.todayWithdrawal - stats.expenseToday,
                month: (stats.monthCash + stats.monthTransfer) - stats.monthWithdrawal - stats.expenseMonth,
                year: (stats.yearCash + stats.yearTransfer) - stats.yearWithdrawal - stats.expenseYear
            },
        ];
        res.json(result);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server Error' });
    }
};

exports.closeCashBox = async (req, res) => {
    try {
        await financeService.closeCashBox(req.body);
        logAction(req, 'FINANCE_WITHDRAWAL', `Closed box for Doctor ID ${req.body.doctor_id}: delivered $${req.body.amount_delivered}`);
        res.status(201).send("Cash box closed successfully");
    } catch (err) {
        if (err.message === "Invalid amount") return res.status(400).send(err.message);
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.payDebt = async (req, res) => {
    try {
        const totalPaid = await financeService.payDebt(req.body, req.user?.user_id);
        res.json({ message: "Payment processed", paid: totalPaid });
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.payInstitutionDebt = async (req, res) => {
    try {
        const totalPaid = await financeService.payInstitutionDebt(req.body);
        logAction(req, 'FINANCE_INSTITUTION_PAYMENT', `Pago de institución ${req.body.institution_id}: $${totalPaid}`);
        res.json({ message: "Institution payment processed", paid: totalPaid });
    } catch (err) {
        sendError(res, err, 'payInstitutionDebt');
    }
};

exports.getAppointmentBalance = async (req, res) => {
    try {
        res.json(await financeService.getAppointmentBalance(req.params.id));
    } catch (err) {
        sendError(res, err, 'getAppointmentBalance');
    }
};

exports.generateAppointmentDebt = async (req, res) => {
    try {
        const balance = await financeService.generateAppointmentDebt(req.params.id);
        logAction(req, 'FINANCE_APPOINTMENT_DEBT', `Cobro generado para el turno ${req.params.id}: ${balance.pending_amount}`);
        res.json(balance);
    } catch (err) {
        sendError(res, err, 'generateAppointmentDebt');
    }
};

exports.payAppointment = async (req, res) => {
    try {
        const body = req.body || {};
        const balance = await financeService.payAppointment(req.params.id, body.payments, body.paid_on);
        const total = (body.payments || []).reduce((acc, p) => acc + Number(p.amount || 0), 0);
        logAction(req, 'FINANCE_APPOINTMENT_PAYMENT',
            `Pago del turno ${req.params.id}: $${total}${body.paid_on ? ` (cobrado el ${body.paid_on})` : ''}`);
        res.json(balance);
    } catch (err) {
        sendError(res, err, 'payAppointment');
    }
};

exports.getRequestBalance = async (req, res) => {
    try {
        res.json(await financeService.getRequestBalance(req.params.id));
    } catch (err) {
        sendError(res, err, 'getRequestBalance');
    }
};

exports.generateRequestDebt = async (req, res) => {
    try {
        const balance = await financeService.generateRequestDebt(req.params.id, req.user?.user_id);
        logAction(req, 'FINANCE_REQUEST_DEBT', `Cobro generado para el pedido ${req.params.id}: ${balance.pending_amount}`);
        res.json(balance);
    } catch (err) {
        sendError(res, err, 'generateRequestDebt');
    }
};

exports.payRequest = async (req, res) => {
    try {
        const balance = await financeService.payRequest(req.params.id, (req.body || {}).payments, (req.body || {}).paid_on);
        const total = ((req.body || {}).payments || []).reduce((acc, p) => acc + Number(p.amount || 0), 0);
        logAction(req, 'FINANCE_REQUEST_PAYMENT', `Pago del pedido ${req.params.id}: $${total}`);
        res.json(balance);
    } catch (err) {
        sendError(res, err, 'payRequest');
    }
};

exports.updateTransaction = async (req, res) => {
    try {
        const { id } = req.params;
        const { amount, description, method, status, transaction_date } = req.body;
        const oldTx = await transactionRepository.findById(id);
        if (!oldTx) return res.status(404).send("Transaction not found");

        // La edición pasa por la base (migración 61): recalcula el estado de pago y, si el cobro ya se
        // había entregado y el cambio deja entregado de más (monto menor, anulado, otro medio u otra
        // fecha), baja la entrega en lo mismo. Lo que no se manda queda como estaba.
        const finalDate = formatLocalSQL(transaction_date) || formatLocalSQL(oldTx.transaction_date);
        const orNull = v => (v === undefined || v === '' ? null : v);
        const result = await pool.query('CALL sp_update_transaction(?, ?, ?, ?, ?, ?)', [
            Number(id), amount == null || amount === '' ? null : Number(amount), orNull(description),
            orNull(method), orNull(status), finalDate
        ]);
        const adjusted = Number(result?.[0]?.[0]?.cash_adjusted) || 0;
        logAction(req, 'FINANCE_UPDATE', `Updated transaction ${id}${adjusted ? ` (entrega de caja bajada $${adjusted})` : ''}`);
        res.json({ message: 'Transaction updated successfully' });
    } catch (err) {
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).json({ error: ruleMsg });
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.deleteTransaction = async (req, res) => {
    try {
        const { id } = req.params;
        const oldTx = await transactionRepository.findById(id);
        if (!oldTx) return res.status(404).send("Transaction not found");

        await transactionRepository.delete(id);
        if (oldTx.appointment_id) await financeService.syncAppointmentPaymentStatus(oldTx.appointment_id, req.user?.user_id);
        if (oldTx.request_id) await financeService.syncRequestPaymentStatus(oldTx.request_id);

        logAction(req, 'FINANCE_DELETE', `Deleted transaction ${id}`);
        res.json({ message: "Transaction deleted" });
    } catch (err) {
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).json({ error: ruleMsg });
        console.error(err);
        res.status(500).send("Server Error");
    }
};

// ---------------------------------------------------------------- caja (migraciones 46 y 47)
// Los cálculos los hace la base; cashService solo lee vistas y llama procedimientos.
const cashService = require('../services/finance/cashService');

const sendCashError = (res, err, context, fallback) => {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) console.error(`[FinanceController] Error in ${context}:`, err);
    res.status(statusCode).json({ error: statusCode >= 500 ? fallback : err.message });
};

exports.getCashReminder = async (req, res) => {
    try {
        res.json(await cashService.getReminder());
    } catch (err) {
        sendCashError(res, err, 'getCashReminder', 'No se pudo leer el aviso de caja.');
    }
};

exports.getCashBox = async (req, res) => {
    try {
        res.json(await cashService.getCashBox(req.query.doctor_id));
    } catch (err) {
        sendCashError(res, err, 'getCashBox', 'No se pudo leer la caja.');
    }
};

exports.getSummary = async (req, res) => {
    try {
        res.json(await cashService.getSummary(req.query.doctor_id));
    } catch (err) {
        sendCashError(res, err, 'getSummary', 'No se pudo leer el resumen.');
    }
};

exports.getLedger = async (req, res) => {
    try {
        res.json(await cashService.getLedger(req.query));
    } catch (err) {
        sendCashError(res, err, 'getLedger', 'No se pudieron leer los movimientos.');
    }
};

exports.closeCashUntil = async (req, res) => {
    try {
        const closures = await cashService.closeUntil(req.body || {}, req.user);
        const total = closures.reduce((acc, c) => acc + c.amount, 0);
        logAction(req, 'FINANCE_CASH_CLOSE', `Cierre de caja hasta ${closures[0] ? closures[0].until_day : '-'}: ${closures.length} entregas, $${total}`);
        res.status(201).json({ closures, total });
    } catch (err) {
        sendCashError(res, err, 'closeCashUntil', 'No se pudo cerrar la caja.');
    }
};

exports.deliverCash = async (req, res) => {
    try {
        const result = await cashService.deliver(req.body || {}, req.user);
        logAction(req, 'FINANCE_WITHDRAWAL', `Entrega de caja médico ${req.body.doctor_id} (${req.body.channel}): $${result.amount}`);
        res.status(201).json(result);
    } catch (err) {
        sendCashError(res, err, 'deliverCash', 'No se pudo registrar la entrega.');
    }
};

exports.voidTransaction = async (req, res) => {
    try {
        const result = await cashService.voidTransaction(req.params.id, (req.body || {}).reason, req.user);
        logAction(req, 'FINANCE_VOID', `Anulada transacción ${req.params.id}: ${(req.body || {}).reason}`);
        res.json(result);
    } catch (err) {
        sendCashError(res, err, 'voidTransaction', 'No se pudo anular el movimiento.');
    }
};
