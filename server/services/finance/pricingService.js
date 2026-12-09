// Precio y reparto entre pagadores (institución u obra social) y paciente: lo calcula la base
// (migración 53). Este servicio solo llama a los procedimientos y adapta el resultado.
const { pool } = require('../../db');

const SERVICES = ['consultation', 'virtual_consultation', 'prescription', 'medical_license', 'certificate'];

const money = (n) => Number(n || 0);
const firstResultSet = (res) => (Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res);

/**
 * Cotiza un servicio. useCoverage = false para "sin institución / sin cobertura".
 * Devuelve { price, patientShare, coverageShare, payers: [{ coverageId, institutionId, insuranceId, name, amount }] }.
 */
async function quote(conn, { doctorId, patientId, service = 'consultation', date = null, useCoverage = true }) {
    if (!SERVICES.includes(service)) service = 'consultation';
    const rows = firstResultSet(await (conn || pool).query(
        'CALL sp_quote_price(?, ?, ?, ?, ?)',
        [patientId, doctorId, service, date, useCoverage ? 1 : 0]
    ));
    const patient = rows.find(r => r.payer === 'patient') || {};
    const payers = rows.filter(r => r.payer === 'coverage').map(r => ({
        coverageId: r.coverage_id,
        institutionId: r.institution_id,
        insuranceId: r.insurance_id,
        name: r.payer_name,
        amount: money(r.amount)
    }));
    const coverageShare = payers.reduce((s, p) => s + p.amount, 0);
    return { price: money(patient.price), patientShare: money(patient.amount), coverageShare, payers };
}

/** Texto para mostrar el reparto ("Precio $80.000 | Municipio X: $50.000 | Paciente: $30.000"). */
function explain({ price, patientShare, payers }) {
    const fmt = (n) => `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
    if (!payers.length) return `Precio ${fmt(price)}${patientShare !== price ? ` | Paciente: ${fmt(patientShare)}` : ''}`;
    return [`Precio ${fmt(price)}`, ...payers.map(p => `${p.name || 'Cobertura'}: ${fmt(p.amount)}`), `Paciente: ${fmt(patientShare)}`].join(' | ');
}

/** Genera las deudas del turno (paciente y pagadores). La base rechaza si ya tiene cobros. */
async function generateAppointmentDebt(conn, appointmentId, useCoverage = true) {
    const rows = firstResultSet(await conn.query('CALL sp_generate_appointment_debt(?, ?)', [appointmentId, useCoverage ? 1 : 0]));
    const r = rows[0] || {};
    return { price: money(r.price), patientShare: money(r.patient_share), coverageShare: money(r.coverage_share) };
}

/** Turno cancelado o ausente: anula la parte de los pagadores (lo pagado vuelve al saldo de la cobertura). */
async function annulAppointmentCoverage(conn, appointmentId) {
    await conn.query('CALL sp_annul_appointment_coverage(?)', [appointmentId]);
}

// Cambió el tipo o el médico del turno: la base vuelve a generar sus deudas si nada cobrado lo impide.
// Devuelve 'recalculado', 'sin_cobros', 'cancelado', 'con_pagos' o 'no_existe' (sp_reprice_appointment).
async function repriceAppointment(conn, appointmentId) {
    await conn.query('CALL sp_reprice_appointment(?, @reprice_result)', [appointmentId]);
    const rows = await conn.query('SELECT @reprice_result AS result');
    return rows[0]?.result || null;
}

module.exports = { quote, explain, generateAppointmentDebt, annulAppointmentCoverage, repriceAppointment, SERVICES };
