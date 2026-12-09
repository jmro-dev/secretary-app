import { useCallback } from 'react';

export const useAppointmentActions = ({
    user,
    t,
    showMessage,
    confirm,
    navigate,
    updateStatus,
    updateAppointment,
    deleteAppointment,
    rescheduleAppointment,
    bookAppointment,
    savePrescription,
    fetchAppointments
}) => {

    const handleReschedule = useCallback(async (apptId, newDateTime) => {
        try {
            const result = await rescheduleAppointment(apptId, newDateTime);
            if (result?.success) {
                fetchAppointments();
            }
            return result;
        } catch {
            showMessage(t('reschedule_error'), 'error');
            return { success: false };
        }
    }, [rescheduleAppointment, showMessage, t, fetchAppointments]);

    const handleCancel = useCallback(async (appt) => {
        if (!await confirm(t('confirm_cancel'))) return;
        try {
            await updateStatus(appt.id, 'cancelled');
            showMessage(t('cancel_success'), 'success');
        } catch {
            showMessage(t('cancel_error'), 'error');
        }
    }, [confirm, updateStatus, showMessage, t]);

    const handleDelete = useCallback(async (appt) => {
        if (!await confirm(t('confirm_delete'))) return;
        try {
            await deleteAppointment(appt.id);
            showMessage(t('delete_success'), 'success');
        } catch {
            showMessage(t('delete_error'), 'error');
        }
    }, [confirm, deleteAppointment, showMessage, t]);

    const handleStatusUpdate = useCallback(async (apptId, newStatus) => {
        try {
            await updateStatus(apptId, newStatus);
            showMessage(t('status_update_success'), 'success');
        } catch {
            showMessage(t('status_update_error'), 'error');
        }
    }, [updateStatus, showMessage, t]);

    const handleTypeUpdate = useCallback(async (apptId, newType) => {
        try {
            // updateAppointment ya muestra el resultado (o el aviso de precio no recalculado)
            await updateAppointment(apptId, { type: newType });
        } catch {
            showMessage(t('type_update_error'), 'error');
        }
    }, [updateAppointment, showMessage, t]);

    return {
        handleReschedule,
        handleCancel,
        handleDelete,
        handleStatusUpdate,
        handleTypeUpdate
    };
};
