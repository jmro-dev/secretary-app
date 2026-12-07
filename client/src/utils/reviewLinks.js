// Navegación desde un aviso de la cola "Para revisar" al turno original:
// Turnos abre el día y el médico del turno y su detalle (ver useAppointmentsPageController, openApptId).
export const appointmentLinkState = (item) => ({
    viewDoctorId: String(item.doctor_id),
    selectedDate: item.appointment_date,
    openApptId: item.appointment_id
});
