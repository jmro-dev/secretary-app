import api from '../api/axios';

export const financeService = {
    // Cotización (la calcula la base). Con appointmentId manda el turno: su reparto real o su fecha.
    // Sin turno: institutionId null = sin cobertura; otro valor o undefined = coberturas del paciente.
    getPricing: async (doctorId, patientId, serviceType, institutionId, appointmentId) => {
        const params = { doctor_id: doctorId, patient_id: patientId, service_type: serviceType };
        if (appointmentId) params.appointment_id = appointmentId;
        else if (institutionId !== undefined) params.institution_id = institutionId === null ? 'none' : institutionId;
        const response = await api.get(`/finances/pricing`, { params });
        return response.data;
    },

    // Saldo del turno: lo que pagó y debe el paciente, y aparte la parte de la institución.
    getAppointmentBalance: async (appointmentId) => {
        const response = await api.get(`/finances/appointments/${appointmentId}/balance`);
        return response.data;
    },

    // Pago de lo que debe el paciente por el turno: payments = [{ amount, method }].
    generateAppointmentDebt: async (appointmentId) => {
        const response = await api.post(`/finances/appointments/${appointmentId}/generate-debt`);
        return response.data;
    },

    getRequestBalance: async (requestId) => {
        const response = await api.get(`/finances/requests/${requestId}/balance`);
        return response.data;
    },

    generateRequestDebt: async (requestId) => {
        const response = await api.post(`/finances/requests/${requestId}/generate-debt`);
        return response.data;
    },

    // paidOn (opcional, 'AAAA-MM-DD'): el día en que se cobró, si se olvidó registrarlo ese día.
    payRequest: async (requestId, payments, paidOn) => {
        const response = await api.post(`/finances/requests/${requestId}/pay`,
            paidOn ? { payments, paid_on: paidOn } : { payments });
        return response.data;
    },

    // paidOn (opcional, 'AAAA-MM-DD'): el día en que se cobró, si se olvidó registrarlo ese día.
    payAppointment: async (appointmentId, payments, paidOn) => {
        const response = await api.post(`/finances/appointments/${appointmentId}/pay`,
            paidOn ? { payments, paid_on: paidOn } : { payments });
        return response.data;
    },

    // Finanzas: caja, días sin cerrar, resumen y movimientos (calculados en la base).
    // Aviso de entrega de caja a las 13 hs (migración 62).
    getCashReminder: async () => (await api.get('/finances/cash/reminder')).data,
    getCashBox: async (doctorId) => (await api.get('/finances/cash', { params: { doctor_id: doctorId || undefined } })).data,
    getSummary: async (doctorId) => (await api.get('/finances/summary', { params: { doctor_id: doctorId || undefined } })).data,
    getLedger: async (params) => (await api.get('/finances/ledger', { params })).data,
    // Entrega todo lo pendiente hasta un día. doctorId / channel null = todos.
    closeCashUntil: async ({ doctorId, until, channel }) =>
        (await api.post('/finances/cash/close', { doctor_id: doctorId || null, until, channel: channel || null })).data,
    deliverCash: async ({ doctorId, channel, amount, description }) =>
        (await api.post('/finances/cash/deliver', { doctor_id: doctorId, channel, amount, description })).data,
    voidTransaction: async (id, reason) => (await api.post(`/finances/transactions/${id}/void`, { reason })).data,

    createTransaction: async (data) => {
        const response = await api.post('/finances/transactions', data);
        return response.data;
    }
};
