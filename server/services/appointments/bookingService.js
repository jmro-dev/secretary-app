const appointmentRepository = require('../../repositories/appointmentRepository');
const patientRepository = require('../../repositories/patientRepository');
const appointmentEvents = require('../../events/appointmentEvents');
const pricingService = require('../finance/pricingService');
const { pool } = require('../../db');
const { ConflictError, NotFoundError, ValidationError } = require('../../utils/errors');

class BookingService {
    async createAppointment(userId, role, data) {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            let patient_id = data.patient_id;
            if (role === 'patient') {
                const patient = await patientRepository.findByUserId(userId, conn);
                if (!patient) throw new NotFoundError("Patient profile not found");
                patient_id = patient.id;
            }
            if (!patient_id) throw new ValidationError('El turno necesita un paciente.');

            const formattedDate = new Date(data.appointment_date).toLocaleString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).replace('T', ' ');

            await appointmentRepository.deleteFromRecentlyFreedSlots(data.doctor_id, formattedDate, conn);

            const existing = await appointmentRepository.findBySlot(data.doctor_id, formattedDate, conn);
            if (existing.length > 0) {
                // Determine if there is any 'active' appointment blocking the slot
                const blockingAppt = existing.find(a => !['reserved', 'cancelled', 'absent', 'suspended'].includes(a.status));

                if (blockingAppt) {
                    throw new ConflictError("Ya existe un turno confirmado en este horario.");
                }

                // If no active appointment blocks, but there is a reservation, handle overwrite
                const reservedAppt = existing.find(a => a.status === 'reserved');
                if (reservedAppt) {
                    await this.handleOverwrite(reservedAppt, data, userId, conn);
                }
            }

            const patientData = await patientRepository.findById(patient_id, conn);
            if (!patientData) throw new ValidationError('El paciente no existe.');
            let finalInstitutionId = data.institution_id === 'none' ? null : (data.institution_id || (patientData ? patientData.institution_id : null));

            const appointmentId = await appointmentRepository.create({
                patient_id,
                doctor_id: data.doctor_id,
                appointment_date: formattedDate,
                reason: data.reason,
                // is_out_of_hours (sobreturno) lo calcula la base con los horarios del médico (migración 49).
                type: data.type,
                status: 'pending',
                institution_id: finalInstitutionId,
                bonified: data.bonified === true || data.bonified === 1 || data.bonified === 'true'
            }, conn);

            let paymentStatus = 'pending';
            if (!data.bonified) {
                paymentStatus = await this.generateDebt(appointmentId, data.institution_id !== 'none', conn);
            }

            await conn.commit();

            // EMIT EVENT
            appointmentEvents.emit('appointmentCreated', {
                appointmentId,
                data,
                patientData,
                paymentStatus,
                userId
            });

            return { id: appointmentId, patient_id };
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    async handleOverwrite(oldAppt, newData, userId, conn) {
        const oldPatient = await patientRepository.findById(oldAppt.patient_id, conn);
        const oldPatientName = oldPatient ? oldPatient.full_name : 'Paciente desconocido';

        await appointmentRepository.createOverwrittenReservation({
            doctor_id: oldAppt.doctor_id,
            slot_date: oldAppt.appointment_date,
            patient_id: oldAppt.patient_id,
            patient_name: oldPatientName
        }, conn);

        if (oldAppt.google_event_id) {
            try {
                const googleSyncService = require('./googleSyncService');
                await googleSyncService.syncDelete(oldAppt.id, oldAppt.doctor_id, oldAppt.google_event_id, userId);
            } catch (syncErr) {
                console.warn(`[handleOverwrite] Google Sync deletion failed: ${syncErr.message}`);
            }
        }

        await appointmentRepository.delete(oldAppt.id, conn);
    }

    // Las deudas las genera la base (sp_generate_appointment_debt, migración 53): precio del médico o
    // convenido, reparto entre coberturas del paciente y paciente, y saldo adelantado del pagador.
    // "Sin institución" en el turno = sin cobertura.
    async generateDebt(appointmentId, useCoverage, conn) {
        await pricingService.generateAppointmentDebt(conn, appointmentId, useCoverage);
        // El estado de pago lo fija la base al registrar los cobros (triggers de transactions).
        return 'pending';
    }
}

module.exports = new BookingService();
