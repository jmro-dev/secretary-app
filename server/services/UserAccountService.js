const { pool } = require('../db');
const userRepository = require('../repositories/userRepository');
const doctorRepository = require('../repositories/doctorRepository');
const patientRepository = require('../repositories/patientRepository');
const secretaryRepository = require('../repositories/secretaryRepository');
const phoneRepository = require('../repositories/phoneRepository');
const medicalRequestRepository = require('../repositories/medicalRequestRepository');
const medicalFileRepository = require('../repositories/medicalFileRepository');
const { saveToRecycleBin } = require('../utils/recycleBin');
const googleContactService = require('./google/GoogleContactService');
const bcrypt = require('bcrypt');

/**
 * UserAccountService
 * Handles complex multi-table transactions for user management.
 */
class UserAccountService {
    async createUser(req, userData) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const { username, password, role, fullName, dni, email, phone, specialty, phoneNumbers } = userData;

            // 1. Create User
            const hash = await bcrypt.hash(password, 10);
            const userId = await userRepository.create({ username, password_hash: hash, role }, conn);

            let profileId;
            if (role === 'doctor') {
                profileId = await doctorRepository.create({ user_id: userId, full_name: fullName, dni, specialty, phone }, conn);
            } else if (role === 'secretary') {
                profileId = await secretaryRepository.create({ user_id: userId, full_name: fullName, dni, phone }, conn);
            } else if (role === 'patient') {
                const { street_name, street_number, floor, apartment, city = 'Tandil', province = 'Buenos Aires', country = 'Argentina' } = userData;
                profileId = await patientRepository.create({
                    user_id: userId, full_name: fullName, dni, phone, email,
                    street_name, street_number, floor, apartment, city, province, country
                }, conn);

                // Sync to Google
                googleContactService.syncContact({ full_name: fullName, dni, phone }).catch(err => console.error("Async Sync Error:", err));
            }

            // 2. Handle Phone Numbers
            if (Array.isArray(phoneNumbers) && profileId) {
                const primaryPhone = await phoneRepository.syncPhones(role, profileId, phoneNumbers, conn);
                if (primaryPhone) {
                    const repo = this._getRepoForRole(role);
                    if (repo) {
                        await repo.updateById ? await repo.updateById(profileId, { phone: primaryPhone }, conn) : await repo.update(profileId, { phone: primaryPhone }, conn);
                    }
                }
            }

            await conn.commit();
            return userId;
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    async updateUser(userId, userData) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const { username, role, full_name, dni, phone, specialty, phoneNumbers } = userData;

            // 1. Update User Record
            await userRepository.update(userId, { username, role }, conn);

            let profileId;
            let repo = this._getRepoForRole(role);

            if (role === 'doctor') {
                const p = await doctorRepository.findByUserId(userId, conn);
                profileId = p?.id;
                if (profileId) await doctorRepository.updateById(profileId, { full_name, dni, phone, specialty }, conn);
            } else if (role === 'secretary') {
                const p = await secretaryRepository.findByUserId(userId, conn);
                profileId = p?.id;
                if (profileId) await secretaryRepository.update(profileId, { full_name, dni, phone }, conn);
            } else if (role === 'patient') {
                const p = await patientRepository.findByUserId(userId, conn);
                profileId = p?.id;
                if (profileId) {
                    const { street_name, street_number, floor, apartment, city, province, country, email } = userData;
                    await patientRepository.update(profileId, { full_name, dni, phone, email, street_name, street_number, floor, apartment, city, province, country }, conn);
                }
            }

            // 2. Handle Phone Numbers
            if (phoneNumbers !== undefined && Array.isArray(phoneNumbers) && profileId) {
                const primaryPhone = await phoneRepository.syncPhones(role, profileId, phoneNumbers, conn);
                if (primaryPhone) {
                    if (repo) {
                        await repo.updateById ? await repo.updateById(profileId, { phone: primaryPhone }, conn) : await repo.update(profileId, { phone: primaryPhone }, conn);
                    }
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

    async deleteUser(req, userId) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            // 1. Get the user's role
            const [userRow] = await conn.query("SELECT id, username, role FROM users WHERE id = ?", [userId]);
            if (!userRow) throw new Error(`User ${userId} not found`);
            const role = userRow.role;

            if (role === 'patient') {
                // 2a. Get patient profile
                const profile = await patientRepository.findByUserId(userId, conn);
                if (!profile) throw new Error(`Patient profile not found for user ${userId}`);
                const patientId = profile.id;

                // Copia completa para la papelera (incluye coberturas y el usuario, para restaurar igual)
                const appointments = await conn.query("SELECT * FROM appointments WHERE patient_id = ?", [patientId]);
                const files = await conn.query("SELECT * FROM patient_files WHERE patient_id = ?", [patientId]);
                const medical_requests = await conn.query("SELECT * FROM medical_requests WHERE patient_id = ?", [patientId]);
                const assigned_doctors = await conn.query("SELECT * FROM patient_doctors WHERE patient_id = ?", [patientId]);
                const coverages = await conn.query("SELECT * FROM patient_coverages WHERE patient_id = ?", [patientId]);
                const phones = await conn.query("SELECT * FROM phone_numbers WHERE entity_type = 'patient' AND entity_id = ?", [patientId]);
                const medications = await conn.query("SELECT * FROM patient_medications WHERE patient_id = ?", [patientId]);

                await saveToRecycleBin(req, 'patient', patientId, profile.full_name, {
                    user: { username: userRow.username },
                    profile, appointments, files, medical_requests, assigned_doctors, coverages, phones, medications
                }, conn);

                // La base decide y borra: si tiene historia de plata no se borra (sp_delete_patient, migración 55)
                await conn.query("CALL sp_delete_patient(?)", [patientId]);

            } else if (role === 'doctor') {
                const profile = await doctorRepository.findByUserId(userId, conn);
                if (profile) {
                    await saveToRecycleBin(req, 'doctor', profile.id, profile.full_name, { profile }, conn);
                    // doctor cascades handle: doctor_schedules, doctor_integrations, etc.
                    await conn.query("DELETE FROM doctors WHERE id = ?", [profile.id]);
                }

            } else if (role === 'secretary') {
                const profile = await secretaryRepository.findByUserId(userId, conn);
                if (profile) {
                    await saveToRecycleBin(req, 'secretary', profile.id, profile.full_name, { profile }, conn);
                    await conn.query("DELETE FROM secretaries WHERE id = ?", [profile.id]);
                }
            }

            // Finally delete the user row
            await conn.query("DELETE FROM users WHERE id = ?", [userId]);

            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    _getRepoForRole(role) {
        switch (role) {
            case 'doctor': return doctorRepository;
            case 'secretary': return secretaryRepository;
            case 'patient': return patientRepository;
            default: return null;
        }
    }
}

module.exports = new UserAccountService();
