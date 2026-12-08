import React from 'react';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import './AppointmentAdminPanel.css';

/**
 * AppointmentAdminPanel Molecule.
 * Actions related to administrative flow (Payment, Status, Scheduling).
 */
const AppointmentAdminPanel = ({
    appt,
    user,
    isGoogle,
    canUnrestricted,
    t,
    onPay,
    onUpdateStatus,
    onReschedule,
    onCancel,
    onDelete,
    onClose,
    onUpdateType,
    onHardEdit,
    onBonify,
    note
}) => {
    const isPendingPayment = (appt.payment_status === 'pending' || appt.payment_status === 'debt' || appt.payment_status === 'partial');

    // Status Logic State Machine
    const canConfirm = ['pending', 'cancelled', 'suspended', 'absent', 'rescheduled'].includes(appt.status);
    const canArrive = appt.status === 'confirmed' && appt.type !== 'virtual';
    const canAttend = appt.status === 'arrived' || (appt.type === 'virtual' && appt.status === 'confirmed');

    // Allow reverting if unrestricted or completed
    const canSuspend = ['pending', 'confirmed', 'rescheduled'].includes(appt.status);
    const canMarkAbsent = ['pending', 'confirmed', 'rescheduled'].includes(appt.status);

    const showAdminPanel = !isGoogle && (appt.status !== 'completed' || canUnrestricted);

    // Visibility refinements based on status
    const canReschedule = appt.status !== 'completed' && appt.status !== 'absent';
    const canPassToVideo = appt.status !== 'completed' && appt.status !== 'absent' && appt.type !== 'virtual';

    if (!showAdminPanel && !isPendingPayment) return null;

    const baseClass = 'appointment-admin-panel';

    return (
        <div className={baseClass}>
            {/* Pay Button / Quick Actions */}
            {isPendingPayment && !isGoogle && (
                <div className={`${baseClass}__group ${baseClass}__group--highlight`}>
                    <div className={`${baseClass}__grid`}>
                        <Button
                            variant="primary"
                            className={`${baseClass}__action`}
                            onClick={() => { onPay(appt); onClose(); }}
                            icon={<Icon name="FINANCES" size="sm" />}
                        >
                            {t('pay')}
                        </Button>
                        <Button
                            variant="secondary"
                            outline
                            className={`${baseClass}__action`}
                            onClick={() => { onBonify(appt); onClose(); }}
                            icon={<Icon name="CARD_GIFTCARD" size="sm" />}
                        >
                            {t('bonify') || 'Bonificar'}
                        </Button>
                    </div>
                </div>
            )}

            {showAdminPanel && (
                <>
                    {/* Attendance Group */}
                    <div className={`${baseClass}__group`}>
                        <h4 className={`${baseClass}__group-title`}>{t('attendance') || 'Asistencia'}</h4>
                        <div className={`${baseClass}__grid`}>
                            {/* 1. Confirm (Restaurar) */}
                            {canConfirm && (
                                <Button
                                    variant="success"
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateStatus(appt.id, 'confirmed'); onClose(); }}
                                    tooltip="Confirmar asistencia (Restaurar)"
                                    icon={<Icon name="CONFIRMED" size="sm" />}
                                >
                                    {t('confirm')}
                                </Button>
                            )}

                            {/* 2. Arrived (Asistió a Sala) - ONLY if Confirmed */}
                            {canArrive && (
                                <Button
                                    variant="secondary"
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateStatus(appt.id, 'arrived'); onClose(); }}
                                    icon={<Icon name="ARRIVED" size="sm" />}
                                >
                                    {t('patient_arrived') || 'En Sala'}
                                </Button>
                            )}

                            {/* 3. Attended (Completed) - ONLY if Arrived */}
                            {canAttend && (
                                <Button
                                    variant="success"
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateStatus(appt.id, 'completed'); onClose(); }}
                                    tooltip="Marcar como atendido"
                                    icon={<Icon name="COMPLETED" size="sm" />}
                                >
                                    {t('attended') || 'Atendido'}
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Management Group */}
                    <div className={`${baseClass}__group`}>
                        <h4 className={`${baseClass}__group-title`}>{t('management') || 'Gestión'}</h4>
                        <div className={`${baseClass}__grid`}>
                            {/* Hard Edit (Always available in Admin Panel) */}
                            <Button
                                variant="secondary"
                                outline
                                className={`${baseClass}__action`}
                                onClick={() => { onHardEdit(appt); onClose(); }}
                                tooltip="Editar detalles del turno"
                                icon={<Icon name="EDIT" size="sm" />}
                            >
                                {t('edit') || 'Editar'}
                            </Button>

                            {canReschedule && (
                                <Button
                                    variant="primary"
                                    outline
                                    className={`${baseClass}__action`}
                                    onClick={() => { onReschedule(appt); onClose(); }}
                                    tooltip="Reprogramar fecha/hora"
                                    icon={<Icon name="APPOINTMENTS" size="sm" />}
                                >
                                    {t('reschedule')}
                                </Button>
                            )}

                            {/* Switch to Virtual */}
                            {canPassToVideo && (
                                <Button
                                    variant="accent"
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateType(appt.id, 'virtual'); onClose(); }}
                                    tooltip="Cambiar tipo a Videollamada"
                                    icon={<Icon name="VIRTUAL" size="sm" />}
                                >
                                    {t('pass_to_video') || 'Pasar a Video'}
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Status/Other Group */}
                    <div className={`${baseClass}__group`}>
                        <h4 className={`${baseClass}__group-title`}>{t('status_label') || 'Estado'}</h4>
                        <div className={`${baseClass}__grid`}>
                            {canSuspend && (
                                <Button
                                    variant="warning"
                                    outline
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateStatus(appt.id, 'suspended'); onClose(); }}
                                    tooltip="Suspendido por la oficina. Cancela momentáneamente sin afectar reputación."
                                    icon={<Icon name="PAUSE_CIRCLE" size="sm" />}
                                >
                                    {t('suspend')}
                                </Button>
                            )}

                            {canMarkAbsent && (
                                <Button
                                    variant="danger"
                                    outline
                                    className={`${baseClass}__action`}
                                    onClick={() => { onUpdateStatus(appt.id, 'absent'); onClose(); }}
                                    tooltip="El paciente faltó sin aviso. BAJA reputación (-1)."
                                    icon={<Icon name="REJECT" size="sm" />}
                                >
                                    {t('absent')}
                                </Button>
                            )}
                        </div>
                    </div>
                </>
            )}

            {!isGoogle && (
                <div className={`${baseClass}__group ${baseClass}__group--danger`}>
                    <h4 className={`${baseClass}__group-title`}>{t('danger_zone') || 'acciones críticas'}</h4>
                    <div className={`${baseClass}__grid`}>
                        <Button
                            variant="danger"
                            outline
                            className={`${baseClass}__action`}
                            onClick={() => { onCancel(appt.id, note); onClose(); }}
                            tooltip="Queda en historial como 'Cancelado'. No afecta reputación."
                            icon={<Icon name="CANCEL" size="sm" />}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            variant="danger"
                            className={`${baseClass}__action`}
                            onClick={() => { onDelete(appt.id, appt.status); onClose(); }}
                            tooltip="Borra permanentemente (Solo errores de carga). No afecta reputación."
                            icon={<Icon name="DELETE_FOREVER" size="sm" />}
                        >
                            {t('delete_error')}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AppointmentAdminPanel;
