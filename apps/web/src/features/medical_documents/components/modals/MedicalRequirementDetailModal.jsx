import React from 'react';
import { Modal } from '@/components/molecules/Modal';
import { Button } from '@/components/atoms/Button';
import { Badge } from '@/components/atoms/Badge';
import { Input } from '@/components/atoms/Input';
import { Icon } from '@/components/atoms/Icon';
import { FormGroup } from '@/components/molecules/FormGroup';
import { MedicationEditor } from '@/features/medical_documents/components/forms/MedicationEditor';
import { extractMedicationDetails } from '@/features/medical_documents/utils/medicationHelpers';

// Molecules
import { RequirementDetailHeader } from '@/features/medical_documents/components/sections/RequirementDetailHeader';
import { RequirementMedicationList } from '@/features/medical_documents/components/lists/RequirementMedicationList';
import { RequirementFeedback } from '@/features/medical_documents/components/sections/RequirementFeedback';

// Styles
import styles from './MedicalRequirementDetailModal.module.css';

/**
 * MedicalRequirementDetailModal Organism (Feature-based).
 * Orchestrates the display and editing of medical request details.
 */
export const MedicalRequirementDetailModal = ({
    selectedRequest,
    onClose,
    t,
    canEdit,
    isEditing,
    handleOpenEdit,
    handleCancelEdit,
    handleSaveEdit,
    editMeds,
    updateEditMed,
    setEditMeds,
    newMedInput,
    setNewMedInput,
    handleAddMed,
    editNotes,
    setEditNotes,
    editDoctorNote,
    setEditDoctorNote,
    checkIsKnown,
    addToChronic,
    typeLabels
}) => {
    if (!selectedRequest) return null;

    return (
        <Modal
            isOpen={!!selectedRequest}
            onClose={onClose}
            title={t('request_detail')}
        >
            <div className={`${styles.MedicalRequirementDetailModal__root}`}>
                <RequirementDetailHeader selectedRequest={selectedRequest} />

                <div className={`${styles.MedicalRequirementDetailModal__infoBar}`}>
                    <Badge variant={selectedRequest.type === 'prescription' ? 'blue' : 'green'}>
                        {typeLabels[selectedRequest.type] || selectedRequest.type}
                    </Badge>
                    {canEdit && !isEditing && (
                        <Button size="sm-compact" variant="secondary" onClick={handleOpenEdit} icon={<Icon name="EDIT" size="xs" />}>
                            {t('edit_list')}
                        </Button>
                    )}
                </div>

                <div className={`${styles.MedicalRequirementDetailModal__body} ${isEditing ? styles.MedicalRequirementDetailModal__bodyEditing : ''}`}>
                    {isEditing ? (
                        <div className={`${styles.MedicalRequirementDetailModal__requirementsEdit}`}>
                            <h4 className={`${styles.MedicalRequirementDetailModal__sectionTitle}`}>
                                <Icon size="md" name="EDIT_NOTE" />
                                {t('editing_medication')}
                            </h4>
                            <MedicationEditor
                                meds={editMeds}
                                onMedChange={updateEditMed}
                                onRemoveMed={(idx) => setEditMeds(prev => prev.filter((_, i) => i !== idx))}
                                newMed={newMedInput}
                                onNewMedChange={(field, val) => setNewMedInput(prev => ({ ...prev, [field]: val }))}
                                onAddMed={handleAddMed}
                                t={t}
                            />
                            <div className={`${styles.MedicalRequirementDetailModal__notes}`}>
                                <FormGroup label={t('request_note')}>
                                    <Input
                                        type="textarea"
                                        value={editNotes}
                                        onChange={(e) => setEditNotes(e.target.value)}
                                        rows={2}
                                    />
                                </FormGroup>

                                <FormGroup label={t('doctor_reply')}>
                                    <Input
                                        type="textarea"
                                        value={editDoctorNote}
                                        onChange={(e) => setEditDoctorNote(e.target.value)}
                                        rows={2}
                                        placeholder={t('doctor_note_placeholder')}
                                    />
                                </FormGroup>
                            </div>
                            <div className={`${styles.MedicalRequirementDetailModal__actions}`}>
                                <Button variant="ghost" onClick={handleCancelEdit}>
                                    {t('cancel')}
                                </Button>
                                <Button variant="primary" onClick={handleSaveEdit} icon={<Icon size="sm" name="SAVE" />}>
                                    {t('save_changes')}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <RequirementMedicationList
                            {...extractMedicationDetails(selectedRequest)}
                            checkIsKnown={checkIsKnown}
                            canEdit={canEdit}
                            addToChronic={addToChronic}
                            t={t}
                        />
                    )}
                </div>

                <RequirementFeedback
                    doctorNote={selectedRequest.doctor_note}
                    secretaryNote={selectedRequest.secretary_note}
                    t={t}
                />

                <div className={`${styles.MedicalRequirementDetailModal__footer}`}>
                    <Button onClick={onClose} variant="secondary">
                        {t('close')}
                    </Button>
                </div>
            </div>
        </Modal>
    );
};

