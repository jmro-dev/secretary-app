import React from 'react';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import './MedicationCard.css';

/**
 * MedicationCard Molecule.
 * Displays medication information with status indicators.
 */
const MedicationCard = ({
    name,
    dose,
    frequency,
    quantity,
    duration,
    isKnown,
    onSave,
    canEdit,
    t
}) => {
    const baseClass = 'medication-card';
    const variantClass = isKnown ? `${baseClass}--known` : `${baseClass}--unknown`;

    return (
        <div className={`${baseClass} ${variantClass}`}>
            <div className={`${baseClass}__header`}>
                <span className={`${baseClass}__name`}>{name}</span>
                {isKnown ? (
                    <Icon name="CONFIRMED" size="md" tone="success" className={`${baseClass}__status-icon`} />
                ) : (
                    canEdit && onSave && (
                        <Button
                            size="sm-compact"
                            variant="secondary"
                            onClick={() => onSave(name)}
                            title={t('save_to_patient_file') || "Guardar en ficha"}
                            icon={<Icon name="SAVE" size="xs" />}
                        >
                            {t('save') || 'Guardar'}
                        </Button>
                    )
                )}
            </div>
            <div className={`${baseClass}__details`}>
                {dose && <span className={`${baseClass}__badge`}>D: {dose}</span>}
                {frequency && <span className={`${baseClass}__badge`}>F: {frequency}</span>}
                {quantity && (
                    <span className={`${baseClass}__badge ${isKnown ? 'badge--success' : 'badge--warning'}`}>
                        {t('qty_short') || 'Cant'}: {quantity}
                    </span>
                )}
                {duration && (
                    <span className={`${baseClass}__duration`}>
                        <Icon name="PENDING" size="xs" />
                        ~{duration} {t('days') || 'días'}
                    </span>
                )}
            </div>
        </div>
    );
};

export default MedicationCard;
