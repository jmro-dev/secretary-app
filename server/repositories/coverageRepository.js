// Coberturas por paciente (migración 52). El reparto, los turnos usados y el saldo los calcula la
// base (migración 53); acá solo se leen y se guardan los datos de la cobertura.
const { pool } = require('../db');
const { setClause } = require('../utils/sqlColumns');

// Columnas que se pueden cargar o editar desde la app
const EDITABLE = ['institution_id', 'insurance_id', 'doctor_id', 'affiliate_number', 'coverage_mode',
    'coverage_value', 'agreed_price', 'services', 'max_appointments', 'valid_from', 'valid_until',
    'priority', 'notes'];

const LIST_SQL = `
    SELECT c.*,
           IF(c.institution_id IS NOT NULL, 'institution', 'insurance') AS payer_type,
           COALESCE(i.name, ins.name) AS payer_name,
           d.full_name AS doctor_name,
           fn_coverage_used(c.id, NULL) AS used_appointments,
           fn_coverage_balance(c.id) AS balance,
           (SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
             WHERE t.coverage_id = c.id AND t.status = 'pending' AND COALESCE(t.is_withdrawal, 0) = 0) AS pending_debt
      FROM patient_coverages c
      LEFT JOIN institutions i ON i.id = c.institution_id
      LEFT JOIN insurances ins ON ins.id = c.insurance_id
      LEFT JOIN doctors d ON d.id = c.doctor_id`;

function pick(data) {
    const out = {};
    for (const k of EDITABLE) if (data[k] !== undefined) out[k] = data[k];
    return out;
}

class CoverageRepository {
    async findByPatient(patientId, conn = pool) {
        return conn.query(`${LIST_SQL} WHERE c.patient_id = ? ORDER BY c.status, c.priority, c.id`, [patientId]);
    }

    async findById(id, conn = pool) {
        const rows = await conn.query(`${LIST_SQL} WHERE c.id = ?`, [id]);
        return rows[0] || null;
    }

    async create(patientId, data, userId, conn = pool) {
        const fields = { ...pick(data), patient_id: patientId, created_by: userId || null };
        const cols = Object.keys(fields);
        const res = await conn.query(
            `INSERT INTO patient_coverages (${cols.map(c => `\`${c}\``).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
            cols.map(c => fields[c])
        );
        return Number(res.insertId);
    }

    async update(id, data, conn = pool) {
        const fields = pick(data);
        if (!Object.keys(fields).length) return 0;
        const res = await conn.query(`UPDATE patient_coverages SET ${setClause(fields)} WHERE id = ?`, [...Object.values(fields), id]);
        return res.affectedRows;
    }

    async setStatus(id, status, conn = pool) {
        const res = await conn.query('UPDATE patient_coverages SET status = ? WHERE id = ?', [status, id]);
        return res.affectedRows;
    }

    /** Pago del pagador por este paciente (adelantado o no): lo imputa la base. */
    async registerPayment(id, amount, method, conn) {
        const rows = await conn.query('CALL sp_coverage_payment(?, ?, ?)', [id, amount, method]);
        const r = (Array.isArray(rows[0]) ? rows[0] : rows)[0] || {};
        return { applied: Number(r.applied || 0), balance: Number(r.balance || 0) };
    }
}

module.exports = new CoverageRepository();
module.exports.EDITABLE = EDITABLE;
