import React from 'react';
import Icon from '../atoms/Icon';
import MedicationCard from './MedicationCard';
import { calculateDuration } from '../../utils/medicationHelpers';

/**
 * RequirementMedicationList Molecule.
 * Displays the list of requested medications, separated by known/habitual and unknown items.
 */
const RequirementMedicationList = ({
    meds,
    notes,
    checkIsKnown,
    canEdit,
    addToChronic,
    t
}) => {
    const knownMeds = meds.filter(m => checkIsKnown(m.name));
    const unknownMeds = meds.filter(m => !checkIsKnown(m.name));

    return (
        <div className="requirements-content">
            {meds.length > 0 && (
                <div className="medication-list">
                    <h4 className="requirements-detail__section-title">
                        <Icon size="xl" name="PRESCRIPTION" />
                        {t('requested_medication') || 'Medicación Solicitada'}
                    </h4>

                    {unknownMeds.length > 0 && (
                        <section className="requirements-detail__group">
                            <h5 className="requirements-detail__group-title requirements-detail__group-title--unknown">
                                <Icon name="WARNING" size="sm" />
                                {t('new_meds_warning') || 'Nuevos / No Habituales'}
                            </h5>
                            <div className="requirements-detail__grid">
                                {unknownMeds.map((m, i) => (
                                    <MedicationCard
                                        key={i}
                                        {...m}
                                        isKnown={false}
                                        canEdit={canEdit}
                                        onSave={addToChronic}
                                        duration={calculateDuration(m.quantity, m.frequency)}
                                        t={t}
                                    />
                                ))}
                            </div>
                        </section>
                    )}

                    {knownMeds.length > 0 && (
                        <section className="requirements-detail__group">
                            <h5 className="requirements-detail__group-title requirements-detail__group-title--known">
                                <Icon name="CERTIFICATE" size="sm" />
                                {t('habitual_meds') || 'Habituales (Validado)'}
                            </h5>
                            <div className="requirements-detail__grid">
                                {knownMeds.map((m, i) => (
                                    <MedicationCard
                                        key={i}
                                        {...m}
                                        isKnown={true}
                                        duration={calculateDuration(m.quantity, m.frequency)}
                                        t={t}
                                    />
                                ))}
                            </div>
                        </section>
                    )}
                </div>
            )}

            {notes && (
                <div className="requirements-detail__notes">
                    <strong className="requirements-detail__label">
                        <Icon name="NOTES" size="sm" />
                        {meds.length > 0 ? t('additional_notes') : t('detail_reason')}:
                    </strong>
                    <div className="requirements-detail__notes-content">
                        {notes}
                    </div>
                </div>
            )}
        </div>
    );
};

export default RequirementMedicationList;
