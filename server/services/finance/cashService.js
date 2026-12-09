const { pool } = require('../../db');
const { ValidationError, NotFoundError } = require('../../utils/errors');

/**
 * Caja, cierres, resumen y lista de movimientos de Finanzas.
 * Los cálculos y las reglas están en la base (migraciones 46 y 47): acá solo se leen las vistas
 * y se llaman los procedimientos dentro de una transacción.
 *   v_cash_box               caja actual por médico y medio (todo el histórico)
 *   v_cash_pending_closures  días con plata sin entregar (las entregas cubren primero lo más viejo)
 *   v_finance_summary        hoy / mes / año por médico y medio
 *   v_debt_summary           deudas por origen y estado (owed = se debe de verdad)
 *   sp_close_cash_until      entregar todo lo pendiente hasta un día
 *   sp_deliver_cash          entregar un monto
 *   sp_void_transaction      anular un movimiento (queda en la historia)
 */

const CHANNELS = ['cash', 'transfer', 'debit', 'credit', 'mercadopago'];
// 'future' = pendientes de turnos que no llegaron o pedidos sin hacer (fn_debt_state 'scheduled').
const STATUSES = ['paid', 'pending', 'void', 'future'];
const KINDS = ['income', 'expense', 'delivery'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Los procedimientos rechazan con SQLSTATE 45000 y un mensaje en español para la secretaría.
function toValidationError(err) {
    if (err && err.sqlState === '45000') return new ValidationError(err.text || err.sqlMessage || 'No se pudo registrar.');
    return err;
}

const num = v => Number(v || 0);
const day = v => {
    if (!v) return null;
    if (v instanceof Date) {
        const p = n => String(n).padStart(2, '0');
        return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
    }
    return String(v).slice(0, 10);
};

function parseDoctorId(value) {
    if (value === undefined || value === null || value === '' || value === 'all') return null;
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('El médico no es válido.');
    return id;
}

function parseChannel(value, { required = false } = {}) {
    if (value === undefined || value === null || value === '' || value === 'all') {
        if (required) throw new ValidationError('Elegí el medio de pago.');
        return null;
    }
    if (!CHANNELS.includes(value)) throw new ValidationError('El medio de pago no es válido.');
    return value;
}

function parseDate(value, label) {
    if (value === undefined || value === null || value === '') return null;
    if (!DATE_RE.test(String(value))) throw new ValidationError(`La fecha ${label} no es válida.`);
    return String(value);
}

// Nombre para dejar en la descripción de cierres y anulaciones.
const userLabel = user => (user && (user.full_name || user.name || user.username)) || null;

async function inTransaction(fn) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await fn(conn);
        await conn.commit();
        return result;
    } catch (err) {
        await conn.rollback();
        throw toValidationError(err);
    } finally {
        conn.release();
    }
}

class CashService {
    // Caja actual y días sin cerrar, por médico y medio.
    // Aviso de entrega de caja (migración 62): por médico, lo que hay para entregar y si ya pasó el
    // corte del día sin ninguna entrega registrada hoy (due). La base decide; la app solo pregunta.
    async getReminder() {
        const rows = await pool.query(
            `SELECT doctor_id, doctor_name, cash_amount, other_amount, total, cutoff_at, due,
                    fn_local_today() AS today
               FROM v_cash_reminder ORDER BY doctor_name`);
        const todayRow = rows[0] ? rows[0].today : (await pool.query('SELECT fn_local_today() AS today'))[0].today;
        return {
            today: day(todayRow),
            doctors: rows.map(r => ({
                doctor_id: r.doctor_id,
                doctor_name: r.doctor_name,
                cash_amount: num(r.cash_amount),
                other_amount: num(r.other_amount),
                total: num(r.total),
                cutoff_at: r.cutoff_at,
                due: Number(r.due) === 1
            }))
        };
    }

    async getCashBox(doctorIdRaw) {
        const doctorId = parseDoctorId(doctorIdRaw);
        const where = doctorId ? 'WHERE doctor_id = ?' : 'WHERE doctor_id IS NOT NULL';
        const params = doctorId ? [doctorId] : [];
        const boxes = await pool.query(
            `SELECT doctor_id, doctor_name, channel, balance, days_pending, oldest_pending_day, last_delivery_day
               FROM v_cash_box ${where} AND channel IN (?) ORDER BY doctor_name, channel`,
            [...params, CHANNELS]
        );
        const pending = await pool.query(
            `SELECT movement_date, doctor_id, doctor_name, channel, income, expense, delivered, to_deliver, is_today
               FROM v_cash_pending_closures ${where} AND channel IN (?)
              ORDER BY movement_date DESC, doctor_name, channel`,
            [...params, CHANNELS]
        );
        const [today] = await pool.query('SELECT fn_local_today() AS today');
        return {
            today: day(today && today.today),
            boxes: boxes.map(b => ({
                doctor_id: b.doctor_id,
                doctor_name: b.doctor_name,
                channel: b.channel,
                balance: num(b.balance),
                days_pending: num(b.days_pending),
                oldest_pending_day: day(b.oldest_pending_day),
                last_delivery_day: day(b.last_delivery_day)
            })),
            pending_days: pending.map(p => ({
                date: day(p.movement_date),
                doctor_id: p.doctor_id,
                doctor_name: p.doctor_name,
                channel: p.channel,
                income: num(p.income),
                expense: num(p.expense),
                delivered: num(p.delivered),
                to_deliver: num(p.to_deliver),
                is_today: num(p.is_today) === 1
            }))
        };
    }

    // Resumen hoy / mes / año por medio y deuda real (solo lo que se debe de verdad).
    async getSummary(doctorIdRaw) {
        const doctorId = parseDoctorId(doctorIdRaw);
        const where = doctorId ? 'WHERE doctor_id = ?' : 'WHERE doctor_id IS NOT NULL';
        const params = doctorId ? [doctorId] : [];
        const rows = await pool.query(
            `SELECT channel,
                    SUM(income_today) AS income_today, SUM(expense_today) AS expense_today, SUM(delivered_today) AS delivered_today,
                    SUM(income_month) AS income_month, SUM(expense_month) AS expense_month, SUM(delivered_month) AS delivered_month,
                    SUM(income_year) AS income_year, SUM(expense_year) AS expense_year, SUM(delivered_year) AS delivered_year,
                    SUM(balance) AS balance
               FROM v_finance_summary ${where} AND channel IN (?)
              GROUP BY channel ORDER BY FIELD(channel, ?)`,
            [...params, CHANNELS, CHANNELS]
        );
        const debts = await pool.query(
            `SELECT origin, SUM(items) AS items, SUM(amount) AS amount
               FROM v_debt_summary ${where} AND debt_state = 'owed'
              GROUP BY origin`,
            params
        );
        const fields = ['income_today', 'expense_today', 'delivered_today', 'income_month', 'expense_month',
            'delivered_month', 'income_year', 'expense_year', 'delivered_year', 'balance'];
        const byChannel = rows.map(r => {
            const out = { channel: r.channel };
            fields.forEach(f => { out[f] = num(r[f]); });
            return out;
        });
        const totals = {};
        fields.forEach(f => { totals[f] = byChannel.reduce((acc, r) => acc + r[f], 0); });
        const debtByOrigin = debts.map(d => ({ origin: d.origin, items: num(d.items), amount: num(d.amount) }));
        return {
            by_channel: byChannel,
            totals,
            debt: {
                amount: debtByOrigin.reduce((acc, d) => acc + d.amount, 0),
                items: debtByOrigin.reduce((acc, d) => acc + d.items, 0),
                by_origin: debtByOrigin
            }
        };
    }

    // Entrega todo lo pendiente hasta un día (incluido). doctor y medio opcionales (= todos).
    async closeUntil({ doctor_id, until, channel }, user) {
        const doctorId = parseDoctorId(doctor_id);
        const untilDay = parseDate(until, 'del cierre');
        const ch = parseChannel(channel);
        return inTransaction(async conn => {
            const result = await conn.query('CALL sp_close_cash_until(?, ?, ?, ?)', [doctorId, untilDay, ch, userLabel(user)]);
            const rows = (result && result[0]) || [];
            return rows.map(r => ({
                doctor_id: r.doctor_id,
                channel: r.channel,
                amount: num(r.amount),
                from_day: day(r.from_day),
                until_day: day(r.until_day)
            }));
        });
    }

    // Entrega de un monto elegido (no puede superar la caja de ese médico y medio).
    async deliver({ doctor_id, channel, amount, description }, user) {
        const doctorId = parseDoctorId(doctor_id);
        if (!doctorId) throw new ValidationError('Elegí el médico.');
        const ch = parseChannel(channel, { required: true });
        const value = Math.round(Number(amount) * 100) / 100;
        if (!Number.isFinite(value) || value <= 0) throw new ValidationError('El monto a entregar tiene que ser mayor a cero.');
        const who = userLabel(user);
        const text = String(description || '').trim() || 'Entrega de caja';
        return inTransaction(async conn => {
            const result = await conn.query('CALL sp_deliver_cash(?, ?, ?, ?)',
                [doctorId, ch, value, who ? `${text} - ${who}` : text]);
            const r = (result && result[0] && result[0][0]) || {};
            return { transaction_id: num(r.transaction_id), amount: num(r.amount), balance_after: num(r.balance_after) };
        });
    }

    // Anula un movimiento: queda en la lista como "Anulado" con el motivo y deja de contar.
    async voidTransaction(id, reason, user) {
        const txId = Number(id);
        if (!Number.isInteger(txId) || txId <= 0) throw new NotFoundError('La transacción no existe.');
        return inTransaction(async conn => {
            const result = await conn.query('CALL sp_void_transaction(?, ?, ?)', [txId, String(reason || ''), userLabel(user)]);
            const r = (result && result[0] && result[0][0]) || {};
            return { transaction_id: txId, previous_status: r.previous_status || null };
        });
    }

    // Lista de movimientos con filtros y páginas en el servidor.
    async getLedger(query) {
        const doctorId = parseDoctorId(query.doctor_id);
        const from = parseDate(query.from, 'desde');
        const to = parseDate(query.to, 'hasta');
        const ch = parseChannel(query.channel);
        const status = query.status && query.status !== 'all' ? String(query.status) : null;
        if (status && !STATUSES.includes(status)) throw new ValidationError('El estado no es válido.');
        const kind = query.kind && query.kind !== 'all' ? String(query.kind) : null;
        if (kind && !KINDS.includes(kind)) throw new ValidationError('El tipo de movimiento no es válido.');
        const search = String(query.q || '').trim().slice(0, 100);
        const pageSize = Math.min(Math.max(parseInt(query.page_size, 10) || 50, 10), 200);
        const page = Math.max(parseInt(query.page, 10) || 1, 1);

        const where = [];
        const params = [];
        if (doctorId) { where.push('t.doctor_id = ?'); params.push(doctorId); }
        if (from) { where.push('t.transaction_date >= ?'); params.push(`${from} 00:00:00`); }
        if (to) { where.push('t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
        if (ch) { where.push('fn_payment_channel(t.method) = ?'); params.push(ch); }
        // Lo "a futuro" no es plata de hoy: va en su propio filtro y no se mezcla con los movimientos.
        if (status === 'future') {
            where.push("t.status = 'pending' AND fn_debt_state(t.appointment_id, t.request_id, t.rental_id) = 'scheduled'");
        } else {
            if (status) { where.push('t.status = ?'); params.push(status); }
            if (status !== 'paid' && status !== 'void') {
                where.push("NOT (t.status = 'pending' AND fn_debt_state(t.appointment_id, t.request_id, t.rental_id) = 'scheduled')");
            }
        }
        if (kind === 'delivery') where.push("(COALESCE(t.is_withdrawal, 0) = 1 OR t.type = 'withdrawal')");
        if (kind === 'income') where.push("(COALESCE(t.is_withdrawal, 0) = 0 AND t.type LIKE 'income%')");
        if (kind === 'expense') where.push("(COALESCE(t.is_withdrawal, 0) = 0 AND t.type LIKE 'expense%')");
        if (search) {
            where.push('(t.description LIKE ? OR pa.full_name LIKE ? OR pu.full_name LIKE ? OR inst.name LIKE ?)');
            const like = `%${search.replace(/[\\%_]/g, m => `\\${m}`)}%`;
            params.push(like, like, like, like);
        }
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        const from_sql = `
              FROM transactions t
              LEFT JOIN appointments a ON a.id = t.appointment_id
              LEFT JOIN patients pa ON pa.id = a.patient_id
              LEFT JOIN (SELECT user_id, MIN(full_name) AS full_name FROM patients GROUP BY user_id) pu
                     ON pu.user_id = t.related_user_id AND a.id IS NULL
              LEFT JOIN institutions inst ON inst.id = t.institution_id
              LEFT JOIN doctors d ON d.id = t.doctor_id`;

        const [agg] = await pool.query(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN t.status = 'paid' AND COALESCE(t.is_withdrawal, 0) = 0 AND t.type LIKE 'income%'
                              AND fn_payment_channel(t.method) <> 'none' THEN t.amount ELSE 0 END) AS income,
                    SUM(CASE WHEN t.status = 'paid' AND COALESCE(t.is_withdrawal, 0) = 0 AND t.type LIKE 'expense%'
                              AND fn_payment_channel(t.method) <> 'none' THEN t.amount ELSE 0 END) AS expense,
                    SUM(CASE WHEN t.status = 'paid' AND (COALESCE(t.is_withdrawal, 0) = 1 OR t.type = 'withdrawal')
                              AND fn_payment_channel(t.method) <> 'none' THEN t.amount ELSE 0 END) AS delivered
             ${from_sql} ${whereSql}`,
            params
        );
        const rows = await pool.query(
            `SELECT t.id, DATE_FORMAT(t.transaction_date, '%Y-%m-%d %H:%i:%s') AS transaction_date, t.type, t.amount, t.description, t.status, t.method,
                    fn_payment_channel(t.method) AS channel,
                    CASE WHEN COALESCE(t.is_withdrawal, 0) = 1 OR t.type = 'withdrawal' THEN 'delivery'
                         WHEN t.type LIKE 'income%' THEN 'income'
                         WHEN t.type LIKE 'expense%' THEN 'expense' ELSE 'other' END AS kind,
                    CASE WHEN t.status = 'pending' THEN fn_debt_state(t.appointment_id, t.request_id, t.rental_id) END AS debt_state,
                    t.appointment_id, t.request_id, t.institution_id, t.doctor_id, t.proof_file,
                    d.full_name AS doctor_name, COALESCE(pa.full_name, pu.full_name) AS patient_name,
                    inst.name AS institution_name, DATE_FORMAT(a.appointment_date, '%Y-%m-%d %H:%i') AS appointment_date, a.status AS appointment_status,
                    i.cbte_nro AS invoice_number, i.punto_vta AS invoice_punto_vta
             ${from_sql}
              LEFT JOIN (SELECT transaction_id, MAX(id) AS id FROM invoices GROUP BY transaction_id) il ON il.transaction_id = t.id
              LEFT JOIN invoices i ON i.id = il.id
             ${whereSql}
             ORDER BY t.transaction_date DESC, t.id DESC
             LIMIT ? OFFSET ?`,
            [...params, pageSize, (page - 1) * pageSize]
        );
        return {
            page,
            page_size: pageSize,
            total: num(agg && agg.total),
            totals: { income: num(agg && agg.income), expense: num(agg && agg.expense), delivered: num(agg && agg.delivered) },
            rows: rows.map(r => ({ ...r, amount: num(r.amount) }))
        };
    }
}

module.exports = new CashService();
module.exports.CHANNELS = CHANNELS;
