const doctorRepository = require('../repositories/doctorRepository');
const phoneRepository = require('../repositories/phoneRepository');
const { ROLES } = require('../constants/roles');
const scheduleRepository = require('../repositories/scheduleRepository');
const { pool } = require('../db');

const PRICE_COLUMNS = ['consultation_price', 'virtual_consultation_price', 'prescription_price',
    'medical_license_price', 'certificate_price'];

/**
 * DoctorService
 * Business logic for doctor management.
 */
class DoctorService {
    async getAllDoctors() {
        const rows = await doctorRepository.findAll();
        if (rows.length > 0) {
            const doctorIds = rows.map(r => r.id);
            const phoneMap = await phoneRepository.findByEntities('doctor', doctorIds);
            rows.forEach(r => {
                r.phoneNumbers = phoneMap[r.id] || [];
            });
        }
        return rows;
    }

    /**
     * Admin y secretaría editan cualquier médico; un médico, solo el suyo.
     * Solo se guardan las columnas editables (doctorRepository.UPDATABLE_COLUMNS): el resto
     * de lo que mande el cliente (id, user_id, rutas de certificados…) se ignora.
     */
    async updateDoctor(user, id, updates) {
        await this._checkPermissions(user, id);
        const { phoneNumbers, schedule } = updates || {};
        const doctorUpdates = {};
        for (const [key, value] of Object.entries(updates || {})) {
            if (doctorRepository.UPDATABLE_COLUMNS.has(key)) doctorUpdates[key] = value;
        }

        // Datos, teléfonos y horarios en UNA transacción: si algo falla (ej.: dos bloques que se pisan,
        // migración 56), no queda nada a medias.
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            if (Object.keys(doctorUpdates).length > 0) {
                await doctorRepository.updateById(id, doctorUpdates, conn);
                // Se cobra el precio del día de la atención: si cambió algún precio, la base recalcula los
                // turnos futuros y pedidos sin hacer que no tengan pagos (migración 60).
                if (Object.keys(doctorUpdates).some(k => PRICE_COLUMNS.includes(k))) {
                    await conn.query('CALL sp_reprice_future(?, 0)', [id]);
                }
            }

            if (phoneNumbers !== undefined) {
                const primaryPhone = await phoneRepository.syncPhones('doctor', id, phoneNumbers, conn);
                if (primaryPhone) {
                    await doctorRepository.updateById(id, { phone: primaryPhone }, conn);
                }
            }

            if (Array.isArray(schedule)) {
                await scheduleRepository.deleteByDoctor(id, conn);
                for (const item of schedule) {
                    await scheduleRepository.create({ ...item, doctor_id: id }, conn);
                }
            }

            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    async _checkPermissions(user, doctorId) {
        const role = user?.role;
        if (role === ROLES.ADMIN || role === ROLES.SECRETARY) return;
        if (role === ROLES.DOCTOR) {
            const own = await doctorRepository.findByUserId(user.user_id);
            if (own && String(own.id) === String(doctorId)) return;
        }
        const err = new Error('Unauthorized: no podés editar este médico');
        err.status = 403;
        throw err;
    }
}

module.exports = new DoctorService();
