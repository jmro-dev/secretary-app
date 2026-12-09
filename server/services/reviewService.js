// Cola de pendientes de revisión (migración 42, tabla pending_reviews).
// La base detecta (sp_refresh_pending_reviews) y la secretaría resuelve desde acá.
// No se corrige nada por programa: "aceptar" un aviso de pago aplica la regla de la base
// (sp_sync_appointment_payment_status) solo cuando una persona lo decide.
const { pool } = require('../db');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

// 'debt' (deudores) llega con la migración 44: queda abierto hasta que se registre el pago o se bonifique.
// Montos solo del paciente (migración 45): la parte de la institución se sigue en Instituciones.
// 'institution_debt' (deuda de institución) llega con la migración 45: se cierra cuando la institución paga.
const KINDS = ['payment_status', 'past_appointment_open', 'debt', 'institution_debt'];
const REFRESH_EVERY_MS = 5 * 60 * 1000;
let lastRefresh = 0;
let refreshing = null;

// Errores de "la migración 42 todavía no está": tabla o procedimiento inexistente.
function isMissingSchema(err) {
    return err && (err.errno === 1146 || err.errno === 1305);
}

// El evento horario de la base puede no correr (event_scheduler apagado): la app refresca la cola
// al consultarla. El contador del menú, como mucho cada 5 minutos; la pantalla, siempre (si la
// secretaría acaba de cambiar un turno, el aviso tiene que desaparecer enseguida).
async function refresh(force = false) {
    if (!force && Date.now() - lastRefresh < REFRESH_EVERY_MS) return;
    if (!refreshing) {
        refreshing = pool.query('CALL sp_refresh_pending_reviews()')
            .then(() => { lastRefresh = Date.now(); })
            .finally(() => { refreshing = null; });
    }
    await refreshing;
}

async function getSummary() {
    try {
        await refresh();
        const rows = await pool.query(
            `SELECT kind, COUNT(*) AS total FROM pending_reviews
              WHERE resolved_at IS NULL GROUP BY kind`
        );
        const byKind = Object.fromEntries(KINDS.map(k => [k, 0]));
        for (const r of rows) byKind[r.kind] = Number(r.total);
        return { available: true, total: Object.values(byKind).reduce((a, b) => a + b, 0), by_kind: byKind };
    } catch (err) {
        if (isMissingSchema(err)) return { available: false, total: 0, by_kind: {} };
        throw err;
    }
}

async function listOpen({ kind } = {}) {
    if (kind && !KINDS.includes(kind)) throw new ValidationError('Tipo de aviso desconocido.');
    try {
        await refresh(true);
        const rows = await pool.query(
            `SELECT r.id, r.kind, r.current_value, r.suggested_value, r.reason, r.detected_at,
                    a.id AS appointment_id, a.appointment_date, a.status, a.payment_status, a.confirmed_at,
                    a.patient_id, a.doctor_id, p.full_name AS patient_name, d.full_name AS doctor_name,
                    COALESCE(SUM(CASE WHEN t.status = 'paid' THEN t.amount END), 0) AS paid_amount,
                    COALESCE(SUM(CASE WHEN t.status = 'pending' THEN t.amount END), 0) AS pending_amount,
                    COALESCE(MAX(vi.institution_id), a.institution_id) AS institution_id,
                    MAX(vi.institution_name) AS institution_name,
                    COALESCE(MAX(vi.institution_paid_amount), 0) AS institution_paid_amount,
                    COALESCE(MAX(vi.institution_pending_amount), 0) AS institution_pending_amount
               FROM pending_reviews r
               JOIN appointments a ON a.id = r.entity_id
               LEFT JOIN patients p ON p.id = a.patient_id
               LEFT JOIN doctors d ON d.id = a.doctor_id
               LEFT JOIN transactions t ON t.appointment_id = a.id AND t.type = 'income_patient'
                                     AND t.institution_id IS NULL AND t.coverage_id IS NULL
               LEFT JOIN (SELECT ti.appointment_id,
                                 MIN(ti.institution_id) AS institution_id,
                                 MIN(i.name) AS institution_name,
                                 SUM(CASE WHEN ti.status = 'paid' THEN ti.amount ELSE 0 END) AS institution_paid_amount,
                                 SUM(CASE WHEN ti.status = 'pending' THEN ti.amount ELSE 0 END) AS institution_pending_amount
                            FROM transactions ti
                            LEFT JOIN institutions i ON i.id = ti.institution_id
                           WHERE (ti.institution_id IS NOT NULL OR ti.coverage_id IS NOT NULL) AND COALESCE(ti.is_withdrawal, 0) = 0
                           GROUP BY ti.appointment_id) vi ON vi.appointment_id = a.id
              WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
                AND (? IS NULL OR r.kind = ?)
              GROUP BY r.id
              ORDER BY a.appointment_date DESC`,
            [kind || null, kind || null]
        );
        return {
            available: true,
            items: rows.map(r => ({
                ...r,
                paid_amount: Number(r.paid_amount),
                pending_amount: Number(r.pending_amount),
                institution_paid_amount: Number(r.institution_paid_amount),
                institution_pending_amount: Number(r.institution_pending_amount)
            }))
        };
    } catch (err) {
        if (isMissingSchema(err)) return { available: false, items: [] };
        throw err;
    }
}

// Un aviso no se puede "dejar como está": eso deja una inconsistencia de negocio abierta.
// Se cierra corrigiendo el turno:
//   'accepted' (solo payment_status): la base recalcula el estado de pago con su regla.
//   O cambiando el turno por el flujo normal (registrar el cobro, marcar atendido/ausente/cancelado):
//   la base cierra el aviso sola (auto_closed) en el próximo refresco.
async function resolve(id, { resolution, note }, userId) {
    if (resolution !== 'accepted') {
        throw new ValidationError('El aviso se resuelve corrigiendo el turno: aplicando la sugerencia o cambiándolo desde "Ver turno".');
    }
    const cleanNote = (note || '').trim();

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [review] = await conn.query(
            'SELECT id, kind, entity_type, entity_id, resolved_at FROM pending_reviews WHERE id = ? FOR UPDATE',
            [id]
        );
        if (!review) throw new NotFoundError('El aviso no existe.');
        if (review.resolved_at) throw new ConflictError('Este aviso ya fue resuelto.');

        if (resolution === 'accepted') {
            if (review.kind !== 'payment_status') {
                throw new ValidationError('Este aviso se resuelve cambiando el estado del turno.');
            }
            await conn.query('CALL sp_sync_appointment_payment_status(?)', [review.entity_id]);
        }

        await conn.query(
            `UPDATE pending_reviews
                SET resolved_at = NOW(), resolved_by = ?, resolution = ?, resolution_note = ?
              WHERE id = ?`,
            [userId || null, resolution, cleanNote || null, id]
        );
        await conn.commit();
        return { id: Number(id), resolution, appointment_id: review.entity_id, kind: review.kind };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

module.exports = { getSummary, listOpen, resolve, refresh, KINDS };
