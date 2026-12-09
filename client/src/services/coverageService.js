import api from '../api/axios';

// Coberturas por paciente (institución u obra social). El reparto lo calcula la base.
export const coverageService = {
    listByPatient: async (patientId) => (await api.get(`/coverages/patient/${patientId}`)).data,
    create: async (patientId, data) => (await api.post(`/coverages/patient/${patientId}`, data)).data,
    update: async (id, data) => (await api.put(`/coverages/${id}`, data)).data,
    cancel: async (id) => (await api.post(`/coverages/${id}/cancel`)).data,
    reactivate: async (id) => (await api.post(`/coverages/${id}/reactivate`)).data,
    // Pago del pagador por este paciente: se imputa a sus deudas y lo que sobra queda como saldo.
    registerPayment: async (id, amount, method) => (await api.post(`/coverages/${id}/payments`, { amount, method })).data
};
