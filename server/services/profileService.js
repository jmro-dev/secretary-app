const doctorRepository = require('../repositories/doctorRepository');
const patientRepository = require('../repositories/patientRepository');
const secretaryRepository = require('../repositories/secretaryRepository');
const phoneRepository = require('../repositories/phoneRepository');


// Campos que cada rol puede cambiar de su propio perfil.
const PROFILE_FIELDS = {
    patient: ['full_name', 'dni', 'medical_history'],
    doctor: ['full_name', 'dni'],
    secretary: ['full_name', 'dni']
};

/**
 * ProfileService
 * Business logic for user profiles across different roles.
 */
class ProfileService {
    async getProfile(user) {
        const { role, user_id } = user;

        if (role === 'admin') {
            return { role, user_id, username: 'Admin' };
        }

        let profile;
        if (role === 'secretary') {
            profile = await secretaryRepository.findByUserId(user_id);
        } else if (role === 'doctor') {
            profile = await doctorRepository.findByUserId(user_id);
        } else if (role === 'patient') {
            profile = await patientRepository.findByUserId(user_id);
        }

        if (profile) {
            const phoneNumbers = await phoneRepository.findByEntity(role, profile.id);
            return { ...profile, role, phoneNumbers };
        }
        return null;
    }

    async updateProfile(user, updates) {
        const { role, user_id } = user;
        const { phoneNumbers } = updates || {};
        // Solo lo que se edita desde Perfil (useProfileController). Lo demás se ignora: sin esto,
        // un paciente podía cambiarse su tarifa (tariff_override / tariff_percent) o cualquier columna.
        const allowed = PROFILE_FIELDS[role] || [];
        const profileUpdates = {};
        for (const key of allowed) {
            if (updates && updates[key] !== undefined) profileUpdates[key] = updates[key];
        }

        let profile;
        let repository;
        if (role === 'patient') {
            profile = await patientRepository.findByUserId(user_id);
            repository = patientRepository;
        } else if (role === 'doctor') {
            profile = await doctorRepository.findByUserId(user_id);
            repository = doctorRepository;
        } else if (role === 'secretary') {
            profile = await secretaryRepository.findByUserId(user_id);
            repository = secretaryRepository;
        }

        if (!profile) throw new Error("Profile not found");

        if (Object.keys(profileUpdates).length > 0) {
            // patientRepository uses update(id, updates), doctor/secretary use updateByUserId
            if (role === 'patient') {
                await repository.update(profile.id, profileUpdates);
            } else {
                await repository.updateByUserId(user_id, profileUpdates);
            }
        }

        if (phoneNumbers !== undefined) {
            const primaryPhone = await phoneRepository.syncPhones(role, profile.id, phoneNumbers);
            if (primaryPhone) {
                if (role === 'patient') {
                    await repository.update(profile.id, { phone: primaryPhone });
                } else {
                    await repository.updateByUserId(user_id, { phone: primaryPhone });
                }
            }
        }
    }
}

module.exports = new ProfileService();
