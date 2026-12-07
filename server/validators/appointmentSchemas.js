const schemas = {
    createAppointment: {
        doctor_id: { required: true, type: 'number' },
        patient_id: { required: false, type: 'number' }, // Opcional solo si el rol es paciente; si no, lo exige bookingService
        appointment_date: { required: true, type: 'date' },
        type: { required: false, enum: ['consultation', 'virtual'] },
        institution_id: { required: false }
    },
    updateStatus: {
        status: { required: true, enum: ['pending', 'confirmed', 'completed', 'cancelled', 'suspended', 'absent', 'rescheduled', 'arrived'] },
        reason: { required: false }
    },
    updatePayment: {
        status: { required: true, enum: ['pending', 'debt', 'paid', 'partial', 'no_charge'] }
    }
};

module.exports = schemas;
