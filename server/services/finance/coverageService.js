const coverageRepository = require('../../repositories/coverageRepository');
const { pool } = require('../../db');

const MODES = ['total', 'fixed', 'percent'];
const SERVICES = ['consultation', 'virtual_consultation', 'prescription', 'medical_license', 'certificate'];

function badRequest(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

const emptyToNull = (v) => (v === '' || v === undefined ? null : v);
const num = (v) => (v === null ? null : Number(v));

// Normaliza lo que manda el formulario. Las reglas de fondo (un solo pagador, valor según la forma,
// fechas, etc.) las controla la base con sus CHECK; acá solo se ordenan los datos.
function normalize(data) {
    const out = {};
    if ('payer_type' in data || 'payer_id' in data) {
        const id = num(emptyToNull(data.payer_id));
        if (!id) throw badRequest('Elegí quién paga (institución u obra social).');
        out.institution_id = data.payer_type === 'insurance' ? null : id;
        out.insurance_id = data.payer_type === 'insurance' ? id : null;
    }
    if ('coverage_mode' in data) {
        if (!MODES.includes(data.coverage_mode)) throw badRequest('Forma de cobertura inválida.');
        out.coverage_mode = data.coverage_mode;
        out.coverage_value = data.coverage_mode === 'total' ? null : num(emptyToNull(data.coverage_value));
        if (data.coverage_mode !== 'total' && (out.coverage_value === null || Number.isNaN(out.coverage_value))) {
            throw badRequest(data.coverage_mode === 'fixed' ? 'Indicá el monto que paga por turno.' : 'Indicá el porcentaje que paga.');
        }
    }
    if ('services' in data) {
        const list = (Array.isArray(data.services) ? data.services : String(data.services || '').split(','))
            .map(s => s.trim()).filter(s => SERVICES.includes(s));
        if (!list.length) throw badRequest('Elegí al menos un servicio cubierto.');
        out.services = list.join(',');
    }
    for (const k of ['doctor_id', 'max_appointments', 'agreed_price', 'priority']) {
        if (k in data) out[k] = num(emptyToNull(data[k]));
    }
    for (const k of ['affiliate_number', 'valid_from', 'valid_until', 'notes']) {
        if (k in data) out[k] = emptyToNull(typeof data[k] === 'string' ? data[k].trim() : data[k]);
    }
    if (out.valid_from === null) delete out.valid_from; // la base pone hoy
    return out;
}

// Errores de la base → 400 con un mensaje entendible
function translateDbError(err) {
    if (err.status) return err;
    if (err.sqlState === '45000') return badRequest(err.text || err.sqlMessage || err.message);
    if (err.errno === 4025) {
        const m = /CONSTRAINT `(\w+)`/.exec(err.sqlMessage || err.message || '');
        const msgs = {
            chk_coverage_one_payer: 'La cobertura tiene que tener un solo pagador.',
            chk_coverage_value: 'El monto o porcentaje no es válido (el porcentaje va de 0 a 100).',
            chk_coverage_agreed_price: 'El precio convenido tiene que ser mayor a cero.',
            chk_coverage_max_appointments: 'La cantidad de turnos tiene que ser mayor a cero.',
            chk_coverage_dates: 'La fecha de fin no puede ser anterior a la de inicio.',
            chk_coverage_priority: 'La prioridad tiene que ser 1 o más.',
            chk_coverage_services: 'Elegí al menos un servicio cubierto.'
        };
        return badRequest(msgs[m && m[1]] || 'Datos de cobertura inválidos.');
    }
    if (err.errno === 1452) return badRequest('El paciente, el pagador o el médico elegido no existe.');
    return err;
}

class CoverageService {
    async listByPatient(patientId) {
        return coverageRepository.findByPatient(patientId);
    }

    async create(patientId, data, userId) {
        try {
            const id = await coverageRepository.create(patientId, normalize(data), userId);
            return coverageRepository.findById(id);
        } catch (e) { throw translateDbError(e); }
    }

    async update(id, data) {
        const { payer_type, payer_id, ...rest } = data;
        const payload = payer_id !== undefined ? { payer_type, payer_id, ...rest } : rest;
        try {
            const n = await coverageRepository.update(id, normalize(payload));
            if (!n && !(await coverageRepository.findById(id))) { const e = new Error('Cobertura no encontrada'); e.status = 404; throw e; }
            return coverageRepository.findById(id);
        } catch (e) { throw translateDbError(e); }
    }

    async setActive(id, active) {
        const n = await coverageRepository.setStatus(id, active ? 'active' : 'cancelled');
        if (!n) { const e = new Error('Cobertura no encontrada'); e.status = 404; throw e; }
        return coverageRepository.findById(id);
    }

    async registerPayment(id, amount, method) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const result = await coverageRepository.registerPayment(id, Number(amount), method, conn);
            await conn.commit();
            return result;
        } catch (e) {
            await conn.rollback();
            throw translateDbError(e);
        } finally {
            conn.release();
        }
    }
}

module.exports = new CoverageService();
