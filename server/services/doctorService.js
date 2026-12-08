const doctorRepository = require('../repositories/doctorRepository');
const phoneRepository = require('../repositories/phoneRepository');
const { ROLES } = require('../constants/roles');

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
        const { phoneNumbers } = updates || {};
        const doctorUpdates = {};
        for (const [key, value] of Object.entries(updates || {})) {
            if (doctorRepository.UPDATABLE_COLUMNS.has(key)) doctorUpdates[key] = value;
        }

        // 1. Update doctor profile
        if (Object.keys(doctorUpdates).length > 0) {
            await doctorRepository.updateById(id, doctorUpdates);
        }

        // 2. Handle Phone Numbers
        if (phoneNumbers !== undefined) {
            const primaryPhone = await phoneRepository.syncPhones('doctor', id, phoneNumbers);
            if (primaryPhone) {
                await doctorRepository.updateById(id, { phone: primaryPhone });
            }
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
