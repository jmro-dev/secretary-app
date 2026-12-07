import api from '../api/axios';

export const financeService = {
    // institutionId: undefined = la institución del paciente; null = sin institución.
    getPricing: async (doctorId, patientId, serviceType, institutionId) => {
        const params = { doctor_id: doctorId, patient_id: patientId, service_type: serviceType };
        if (institutionId !== undefined) params.institution_id = institutionId === null ? 'none' : institutionId;
        const response = await api.get(`/finances/pricing`, { params });
        return response.data;
    },

    // Saldo del turno: lo que pagó y debe el paciente, y aparte la parte de la institución.
    getAppointmentBalance: async (appointmentId) => {
        const response = await api.get(`/finances/appointments/${appointmentId}/balance`);
        return response.data;
    },

    // Pago de lo que debe el paciente por el turno: payments = [{ amount, method }].
    payAppointment: async (appointmentId, payments) => {
        const response = await api.post(`/finances/appointments/${appointmentId}/pay`, { payments });
        return response.data;
    },

    createTransaction: async (data) => {
        const response = await api.post('/finances/transactions', data);
        return response.data;
    }
};
