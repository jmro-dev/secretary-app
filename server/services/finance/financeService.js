const transactionRepository = require('../../repositories/transactionRepository');
const appointmentRepository = require('../../repositories/appointmentRepository');
const patientRepository = require('../../repositories/patientRepository');
const medicalRequestRepository = require('../../repositories/medicalRequestRepository');
const prescriptionRepository = require('../../repositories/prescriptionRepository');
const { pool } = require('../../db');
const { formatLocalSQL, nowLocalSQL } = require('../../utils/dateUtils');
const pricingService = require('./pricingService');
const { ValidationError, NotFoundError } = require('../../utils/errors');

// Los procedimientos de pago (migración 45) rechazan con SQLSTATE 45000 y un mensaje en español.
function toValidationError(err) {
    if (err && err.sqlState === '45000') return new ValidationError(err.text || err.sqlMessage || 'No se pudo registrar el pago.');
    return err;
}

// Normaliza [{amount, method}] y rechaza montos o medios inválidos antes de ir a la base.
function normalizePayments(payments) {
    if (!Array.isArray(payments) || payments.length === 0) throw new ValidationError('Indicá al menos un pago.');
    return payments.map(p => {
        const amount = Math.round(Number(p && p.amount) * 100) / 100;
        const method = String((p && p.method) || '').trim();
        if (!Number.isFinite(amount) || amount <= 0) throw new ValidationError('Cada pago tiene que tener un monto mayor a cero.');
        if (!method) throw new ValidationError('Cada pago tiene que tener un medio de pago.');
        return { amount, method };
    });
}

class FinanceService {
    async createTransaction(data, userId) {
        if (!data.doctor_id) {
            throw new Error("Doctor ID is required for transactions");
        }
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const finalDate = formatLocalSQL(data.transaction_date) || nowLocalSQL();

            // 1. Cleanup pending: solo la parte del paciente. La parte de la institución se cobra
            //    desde Instituciones y nunca se borra desde acá.
            if (data.appointment_id) {
                console.log(`[FinanceService] Deleting patient pending for Appointment: ${data.appointment_id}`);
                await transactionRepository.deletePatientPendingByAppointment(data.appointment_id, conn);
            }

            let lastInsertId;

            // 2. Register Payments
            if (Array.isArray(data.payments) && data.payments.length > 0) {
                for (const p of data.payments) {
                    if (Number(p.amount) > 0) {
                        const methodSuffix = data.payments.length > 1 ? ` [${(p.method || 'cash').toUpperCase()}]` : '';
                        lastInsertId = await transactionRepository.create({
                            ...data,
                            amount: p.amount,
                            description: `${data.description}${methodSuffix}`,
                            method: p.method || 'cash',
                            status: data.status || 'paid',
                            transaction_date: finalDate
                        }, conn);
                    }
                }
            } else if (Number(data.amount) > 0) {
                lastInsertId = await transactionRepository.create({
                    ...data,
                    transaction_date: finalDate
                }, conn);
            }

            // 3. Register Debt
            if (Number(data.debt_amount) > 0) {
                await transactionRepository.create({
                    ...data,
                    amount: data.debt_amount,
                    description: `DEBT: ${data.description}`,
                    method: 'on_account',
                    status: 'pending',
                    transaction_date: finalDate
                }, conn);
            }

            // 4. Sync
            if (data.appointment_id) await this.syncAppointmentPaymentStatus(data.appointment_id, userId, conn);
            if (data.request_id) await this.syncRequestPaymentStatus(data.request_id, conn);

            await conn.commit();
            return lastInsertId;
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    async payDebt(data, currentUserId) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const { patient_id, amount, method, doctor_id } = data;
            const payAmount = parseFloat(amount);

            const userId = await patientRepository.findUserIdById(patient_id, conn);
            if (!userId) throw new Error("Patient not found");

            const debts = await transactionRepository.findPendingByUserId(userId, conn);
            let remaining = payAmount;
            let totalPaid = 0;

            for (const debt of debts) {
                if (remaining <= 0.01) break;
                const debtAmount = Number(debt.amount);

                if (remaining >= debtAmount) {
                    await transactionRepository.update(debt.id, {
                        status: 'paid',
                        method: method,
                        description: `${debt.description} - Paid`
                    }, conn);
                    if (debt.appointment_id) await this.syncAppointmentPaymentStatus(debt.appointment_id, currentUserId, conn);
                    if (debt.request_id) await this.syncRequestPaymentStatus(debt.request_id, conn);
                    remaining -= debtAmount;
                    totalPaid += debtAmount;
                } else {
                    await transactionRepository.update(debt.id, {
                        status: 'paid',
                        amount: remaining,
                        method: method,
                        description: `${debt.description} - Paid Part`
                    }, conn);

                    const remainder = debtAmount - remaining;
                    await transactionRepository.create({
                        ...debt,
                        amount: remainder,
                        method: 'on_account',
                        status: 'pending'
                    }, conn);

                    if (debt.appointment_id) await this.syncAppointmentPaymentStatus(debt.appointment_id, currentUserId, conn);
                    if (debt.request_id) await this.syncRequestPaymentStatus(debt.request_id, conn);
                    totalPaid += remaining;
                    remaining = 0;
                }
            }

            if (remaining > 0.01) {
                await transactionRepository.create({
                    type: 'income_patient',
                    amount: remaining,
                    description: 'Advance Payment / Credit',
                    related_user_id: userId,
                    doctor_id: doctor_id || null,
                    method: method,
                    status: 'paid',
                    transaction_date: nowLocalSQL()
                }, conn);
                totalPaid += remaining;
            }

            await conn.commit();
            return totalPaid;
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    async getTransactions(user, filters) {
        const today = nowLocalSQL().split(' ')[0];

        let patientUserId = null;
        if (filters.patientId) {
            patientUserId = await patientRepository.findUserIdById(filters.patientId);
        }

        const rows = await transactionRepository.findFiltered({
            role: user.role,
            user_id: user.user_id,
            doctor_id: filters.doctor_id,
            patient_user_id: patientUserId,
            institution_id: filters.institution_id,
            today
        });
        return rows;
    }

    // Cobro a una institución: la imputación la hace la base (sp_pay_institution_debt, migración 45).
    async payInstitutionDebt(data) {
        const { institution_id, amount, method, transaction_ids } = data;
        const payAmount = Number(amount);
        if (!Number.isFinite(payAmount) || payAmount <= 0) throw new ValidationError('El monto a pagar tiene que ser mayor a cero.');
        const ids = Array.isArray(transaction_ids) && transaction_ids.length > 0
            ? transaction_ids.map(Number).filter(Number.isInteger).join(',')
            : null;

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const result = await conn.query('CALL sp_pay_institution_debt(?, ?, ?, ?)',
                [institution_id, payAmount, method || 'cash', ids]);
            await conn.commit();
            const row = (result && result[0] && result[0][0]) || {};
            return Number(row.paid || 0) + Number(row.advance || 0);
        } catch (err) {
            await conn.rollback();
            throw toValidationError(err);
        } finally {
            conn.release();
        }
    }

    // Saldo de un turno para el botón "Pagar": lo que pagó y debe el paciente y, aparte, la parte
    // de la institución (que se cobra desde Instituciones). Sale de v_appointment_details.
    async getAppointmentBalance(appointmentId, conn) {
        const connection = conn || pool;
        const rows = await connection.query(
            `SELECT id, appointment_date, status, payment_status, bonified,
                    patient_id, patient_name, doctor_id, doctor_name,
                    institution_id, institution_name,
                    paid_amount, pending_amount, institution_paid_amount, institution_pending_amount, total_cost
               FROM v_appointment_details WHERE id = ?`,
            [appointmentId]
        );
        const r = rows[0];
        if (!r) throw new NotFoundError('El turno no existe.');
        const num = v => Number(v || 0);
        return {
            ...r,
            bonified: num(r.bonified),
            paid_amount: num(r.paid_amount),
            pending_amount: num(r.pending_amount),
            institution_paid_amount: num(r.institution_paid_amount),
            institution_pending_amount: num(r.institution_pending_amount),
            total_cost: num(r.total_cost)
        };
    }

    // Pago de lo que debe el paciente por un turno. La base imputa cada medio de pago a los
    // pendientes del paciente (sp_pay_appointment_debt, migración 45); todo en una transacción.
    // Turno sin ningún cobro generado (turnos viejos o de antes de la migración 53): la base genera la
    // deuda con el precio del médico o el convenido y el reparto con la cobertura, y después se cobra
    // con payAppointment. Usa la cobertura si el turno tiene institución.
    async generateAppointmentDebt(appointmentId) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const [appt] = await conn.query('SELECT id, status, institution_id FROM appointments WHERE id = ? FOR UPDATE', [appointmentId]);
            if (!appt) throw new NotFoundError('El turno no existe.');
            if (['cancelled', 'suspended'].includes(appt.status)) {
                throw new ValidationError('El turno está cancelado o suspendido: no se le genera cobro.');
            }
            await pricingService.generateAppointmentDebt(conn, appointmentId, appt.institution_id != null);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw toValidationError(err);
        } finally {
            conn.release();
        }
        return this.getAppointmentBalance(appointmentId);
    }

    // paidOn (opcional, 'AAAA-MM-DD'): el día en que se cobró de verdad, para un cobro que se olvidó
    // registrar ese día (migración 61). Sin fecha = hoy. La base valida que no sea futura ni muy vieja.
    async payAppointment(appointmentId, payments, paidOn) {
        const lines = normalizePayments(payments);
        if (paidOn != null && paidOn !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(paidOn))) {
            throw new ValidationError('La fecha del cobro no es válida.');
        }
        const paidOnDate = paidOn ? String(paidOn) : null;
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            // Con varios medios, el error tiene que hablar del total (cada CALL valida solo su parte).
            const total = lines.reduce((acc, l) => acc + l.amount, 0);
            const [due] = await conn.query('SELECT fn_appointment_patient_pending(?) AS pending', [appointmentId]);
            const pending = Number(due && due.pending) || 0;
            if (lines.length > 1 && pending > 0 && total > pending) {
                const fmt = v => `$${v.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
                throw new ValidationError(`El total (${fmt(total)}) supera lo que debe el paciente (${fmt(pending)}).`);
            }
            for (const line of lines) {
                await conn.query('CALL sp_pay_appointment_debt_on(?, ?, ?, ?, ?)',
                    [appointmentId, line.amount, line.method,
                        lines.length > 1 ? `Pago del turno [${line.method.toUpperCase()}]` : 'Pago del turno', paidOnDate]);
            }
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw toValidationError(err);
        } finally {
            conn.release();
        }
        return this.getAppointmentBalance(appointmentId);
    }

    // El estado de pago del turno lo calcula la base (migración 41: fn_appointment_payment_status).
    // Pedir un turno no genera deuda: 'debt' solo si se atendió o confirmó y no vino; cancelado,
    // suspendido o ausente sin confirmar queda 'no_charge'; lo que figura 'paid' no baja solo.
    // Los triggers de transactions ya lo recalculan; esta llamada lo asegura dentro de la transacción.
    async syncAppointmentPaymentStatus(appointmentId, userId, conn) {
        const connection = conn || pool;
        await connection.query('CALL sp_sync_appointment_payment_status(?)', [appointmentId]);
    }

    // El estado de pago del pedido lo calcula la base (migración 59: sin contar anulados).
    async syncRequestPaymentStatus(requestId, conn) {
        await (conn || pool).query('CALL sp_sync_request_payment_status(?)', [requestId]);
    }

    // ---- Cobro de pedidos (recetas, licencias, certificados) por la base: migración 59 ----
    async getRequestBalance(requestId, conn) {
        const connection = conn || pool;
        const rows = await connection.query(
            `SELECT r.id, r.type, r.status, r.payment_status, r.created_at,
                    DATE_FORMAT(fn_request_day(r.id), '%Y-%m-%d') AS request_day,
                    r.patient_id, p.full_name AS patient_name, r.doctor_id, d.full_name AS doctor_name,
                    fn_request_patient_pending(r.id) AS pending_amount,
                    (SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
                      WHERE t.request_id = r.id AND t.status = 'paid') AS paid_amount,
                    (SELECT COUNT(*) FROM transactions t
                      WHERE t.request_id = r.id AND t.status <> 'void') AS charges
               FROM medical_requests r
               JOIN patients p ON p.id = r.patient_id
               JOIN doctors d ON d.id = r.doctor_id
              WHERE r.id = ?`,
            [requestId]
        );
        const r = rows[0];
        if (!r) throw new NotFoundError('El pedido no existe.');
        const num = v => Number(v || 0);
        return {
            ...r,
            bonified: r.payment_status === 'bonified' ? 1 : 0,
            pending_amount: num(r.pending_amount),
            paid_amount: num(r.paid_amount),
            charges: num(r.charges)
        };
    }

    // Pedido sin ningún cobro generado (por ejemplo, todavía no se hizo): la base cotiza el precio
    // del médico para ese tipo de pedido (con la cobertura del paciente) y queda como deuda.
    async generateRequestDebt(requestId, userId) {
        const medicalRequestService = require('../medical/MedicalRequestService');
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const [req] = await conn.query('SELECT id, status FROM medical_requests WHERE id = ? FOR UPDATE', [requestId]);
            if (!req) throw new NotFoundError('El pedido no existe.');
            if (req.status === 'rejected') throw new ValidationError('El pedido está rechazado: no se le genera cobro.');
            const [cnt] = await conn.query("SELECT COUNT(*) AS n FROM transactions WHERE request_id = ? AND status <> 'void'", [requestId]);
            if (Number(cnt.n) > 0) throw new ValidationError('El pedido ya tiene cobros generados.');
            await medicalRequestService.generateRequestDebt(conn, requestId, userId);
            await this.syncRequestPaymentStatus(requestId, conn);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw toValidationError(err);
        } finally {
            conn.release();
        }
        return this.getRequestBalance(requestId);
    }

    // Pago de lo que debe el paciente por un pedido: la base imputa cada medio de pago y rechaza si
    // supera lo que debe (sp_pay_request_debt_on). Todo en una transacción.
    // paidOn ('AAAA-MM-DD' u omitido = hoy): el día en que se cobró, si se olvidó registrarlo (migración 63).
    async payRequest(requestId, payments, paidOn) {
        const lines = normalizePayments(payments);
        if (paidOn != null && paidOn !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(paidOn))) {
            throw new ValidationError('La fecha del cobro no es válida.');
        }
        const paidOnDate = paidOn ? String(paidOn) : null;
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const total = lines.reduce((acc, l) => acc + l.amount, 0);
            const [due] = await conn.query('SELECT fn_request_patient_pending(?) AS pending', [requestId]);
            const pending = Number(due && due.pending) || 0;
            if (lines.length > 1 && pending > 0 && total > pending) {
                const fmt = v => `$${v.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
                throw new ValidationError(`El total (${fmt(total)}) supera lo que debe el paciente (${fmt(pending)}).`);
            }
            for (const line of lines) {
                await conn.query('CALL sp_pay_request_debt_on(?, ?, ?, ?, ?)',
                    [requestId, line.amount, line.method, lines.length > 1 ? `Pago del pedido [${line.method.toUpperCase()}]` : 'Pago del pedido', paidOnDate]);
            }
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw toValidationError(err);
        } finally {
            conn.release();
        }
        return this.getRequestBalance(requestId);
    }

    async closeCashBox(data) {
        const { doctor_id, amount_delivered, description } = data;
        const amount = parseFloat(amount_delivered);
        if (isNaN(amount)) throw new Error("Invalid amount");

        await transactionRepository.create({
            type: 'withdrawal',
            amount,
            description,
            doctor_id,
            status: 'paid',
            is_withdrawal: true,
            transaction_date: nowLocalSQL()
        });
    }

    // Cotización desde la base. institutionId null = "sin institución" (sin cobertura); cualquier otro
    // valor = las coberturas vigentes del paciente (las decide la base, no la institución elegida).
    async getPricing(doctorId, patientId, serviceType, institutionId) {
        const q = await pricingService.quote(pool, {
            doctorId, patientId, service: serviceType, useCoverage: institutionId !== null
        });
        return { ...q, explanation: pricingService.explain(q) };
    }

    // Cotización de un turno: si ya tiene cobros, el reparto real (paciente y cada pagador); si no,
    // lo que calcularía la base con la fecha y el tipo del turno.
    async getAppointmentPricing(appointmentId) {
        const appts = await pool.query(
            "SELECT patient_id, doctor_id, type, DATE(appointment_date) AS d FROM appointments WHERE id = ?", [appointmentId]);
        const a = appts[0];
        if (!a) { const e = new Error('Turno no encontrado'); e.status = 404; throw e; }
        const rows = await pool.query(
            `SELECT t.coverage_id, t.institution_id, COALESCE(i.name, ins.name) AS name, SUM(t.amount) AS amount,
                    (t.institution_id IS NULL AND t.coverage_id IS NULL) AS is_patient
               FROM transactions t
               LEFT JOIN patient_coverages c ON c.id = t.coverage_id
               LEFT JOIN institutions i ON i.id = COALESCE(t.institution_id, c.institution_id)
               LEFT JOIN insurances ins ON ins.id = c.insurance_id
              WHERE t.appointment_id = ? AND t.status IN ('paid', 'pending') AND COALESCE(t.is_withdrawal, 0) = 0
                AND COALESCE(t.method, '') <> 'bonified'
              GROUP BY t.coverage_id, t.institution_id, is_patient`, [appointmentId]);
        let q;
        if (rows.length) {
            const payers = rows.filter(r => !Number(r.is_patient)).map(r => ({
                coverageId: r.coverage_id, institutionId: r.institution_id, insuranceId: null,
                name: r.name, amount: Number(r.amount)
            }));
            const patientShare = rows.filter(r => Number(r.is_patient)).reduce((s, r) => s + Number(r.amount), 0);
            const coverageShare = payers.reduce((s, p) => s + p.amount, 0);
            q = { price: patientShare + coverageShare, patientShare, coverageShare, payers };
        } else {
            q = await pricingService.quote(pool, {
                doctorId: a.doctor_id, patientId: a.patient_id,
                service: a.type === 'virtual' ? 'virtual_consultation' : 'consultation', date: a.d
            });
        }
        return { ...q, explanation: pricingService.explain(q) };
    }

    async markAsBonified(id, type, conn) {
        const connection = conn || await pool.getConnection();
        try {
            if (type === 'appointment') {
                const appt = await appointmentRepository.findById(id, connection);
                if (!appt) throw new Error("Turno no encontrado");

                // Check if already paid (and not bonified)
                if (appt.payment_status === 'paid' && !appt.bonified) {
                    throw new Error("No se puede bonificar un turno que ya ha sido pagado.");
                }

                const pendings = await transactionRepository.findPendingByAppointment(id, connection);
                if (pendings.length > 0) {
                    for (const tx of pendings) {
                        await transactionRepository.update(tx.id, {
                            status: 'paid',
                            amount: 0,
                            method: 'bonified',
                            description: (tx.description || '') + " (Bonificado)"
                        }, connection);
                    }
                } else {
                    if (appt) {
                        await transactionRepository.create({
                            type: 'income',
                            amount: 0,
                            description: `${appt.reason || 'Consulta'} (Bonificado)`,
                            related_user_id: appt.patient_id ? (await patientRepository.findById(appt.patient_id, connection))?.user_id : null,
                            doctor_id: appt.doctor_id,
                            appointment_id: id,
                            transaction_date: appt.appointment_date,
                            method: 'bonified',
                            status: 'paid'
                        }, connection);
                    }
                }
                await appointmentRepository.update(id, { payment_status: 'paid', bonified: 1 }, connection);
            } else if (type === 'request') {
                const req = await medicalRequestRepository.findById(id, connection);
                if (!req) throw new Error("Solicitud no encontrada");

                // Check if already paid
                if (req.payment_status === 'paid') {
                    throw new Error("No se puede bonificar una solicitud que ya ha sido pagada.");
                }

                const pendings = await transactionRepository.findPendingByRequest(id, connection);
                if (pendings.length > 0) {
                    for (const tx of pendings) {
                        await transactionRepository.update(tx.id, {
                            status: 'paid',
                            amount: 0,
                            method: 'bonified',
                            description: (tx.description || '') + " (Bonificado)"
                        }, connection);
                    }
                } else {
                    if (req) {
                        await transactionRepository.create({
                            type: 'income',
                            amount: 0,
                            description: `Solicitud: ${req.type} (Bonificado)`,
                            related_user_id: req.user_id,
                            doctor_id: req.doctor_id,
                            request_id: id,
                            transaction_date: req.created_at,
                            method: 'bonified',
                            status: 'paid'
                        }, connection);
                    }
                }
                await medicalRequestRepository.update(id, { payment_status: 'bonified', debt_amount: 0 }, connection);
            } else if (type === 'prescription') {
                // Here id is prescriptionId
                const prescription = await prescriptionRepository.findById(id, connection);
                if (!prescription) throw new Error("Receta no encontrada");

                // Check if already bonified. If not, check if it has paid transactions
                // (Prescriptions usually don't have their own payment_status in the main table yet, 
                // but they are linked to appointment transactions or standalone ones)
                // If it's already bonified, we allow it (idempotency).
                if (prescription.bonified) return;

                if (prescription.appointment_id) {
                    // Check if there are PAID transactions for this prescription
                    const paidTx = await connection.query(
                        "SELECT id FROM transactions WHERE appointment_id = ? AND description LIKE 'Prescription%' AND status = 'paid'",
                        [prescription.appointment_id]
                    );
                    if (paidTx.length > 0) {
                        throw new Error("No se puede bonificar una receta que ya ha sido pagada.");
                    }

                    await connection.query(
                        "DELETE FROM transactions WHERE appointment_id = ? AND description LIKE 'Prescription%' AND status = 'pending'",
                        [prescription.appointment_id]
                    );
                }
                await prescriptionRepository.update(id, { bonified: 1 }, connection);
            }
        } finally {
            if (!conn) connection.release();
        }
    }
}

module.exports = new FinanceService();
