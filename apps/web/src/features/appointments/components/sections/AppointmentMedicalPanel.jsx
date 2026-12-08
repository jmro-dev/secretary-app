import React from 'react';
import { Button } from '@/components/atoms/Button';
import { Icon } from '@/components/atoms/Icon';
import { Input } from '@/components/atoms/Input';
import styles from './AppointmentMedicalPanel.module.css';

/**
 * AppointmentMedicalPanel Molecule (Internal to feature).
 */
export const AppointmentMedicalPanel = ({
    appt, user, permissions, t, onHistory, onPrescribe, onUpdateStatus, note, setNote, onSaveNote, confirm, onClose
}) => {
    const { canDeletePrescription, canDeleteFile } = permissions;
    const showHistory = user.role === 'doctor' || user.role === 'admin' || canDeleteFile;
    const showPrescribe = user.role === 'doctor' || user.role === 'admin' || canDeletePrescription;
    const isDoctorOrAdmin = user.role === 'doctor' || user.role === 'admin';

    const baseClass = styles.AppointmentMedicalPanel__root;

    return (
        <section className={baseClass}>
            <h4 className={`${baseClass}__title`}>
                <Icon name="DOCTORS" size="md" />
                {t('medical_panel')}
            </h4>
            <div className={`${baseClass}__actions`}>
                {showHistory && (
                    <Button
                        variant="primary" className={`${baseClass}__action`}
                        onClick={() => onHistory(appt)}
                        icon={<Icon name="HISTORY" size="sm" />}
                    >
                        {t('view_history')}
                    </Button>
                )}
                {showPrescribe && (
                    <Button
                        variant="accent" className={`${baseClass}__action`}
                        onClick={() => onPrescribe(appt)}
                        icon={<Icon name="PRESCRIPTION" size="sm" />}
                    >
                        {t('prescribe')}
                    </Button>
                )}
                {isDoctorOrAdmin && (appt.status === 'arrived' || (appt.type === 'virtual' && appt.status === 'confirmed')) && (
                    <Button
                        variant="success" className={`${baseClass}__action ${baseClass}__action--full`}
                        onClick={async () => {
                            if (await confirm(t('confirm_attended'))) {
                                onUpdateStatus(appt.id, 'completed');
                                onClose();
                            }
                        }}
                        icon={<Icon name="CONFIRMED" size="sm" />}
                    >
                        {t('attended')}
                    </Button>
                )}
            </div>
            <div className={`${baseClass}__note-section`}>
                <Input
                    type="text" className={`${baseClass}__note-input`}
                    placeholder={t('evolution_note_placeholder')}
                    value={note} onChange={(e) => setNote(e.target.value)}
                />
                <Button
                    variant="secondary" className={`${baseClass}__save-btn`}
                    onClick={onSaveNote} icon={<Icon name="SAVE" size="md" />}
                />
            </div>
        </section>
    );
};

