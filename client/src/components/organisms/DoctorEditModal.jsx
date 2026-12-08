import React from 'react';
import Modal from '../molecules/Modal';
import Button from '../atoms/Button';
import FormGroup from '../molecules/FormGroup';
import Input from '../atoms/Input';
import Switch from '../atoms/Switch';
import TabNav from '../molecules/TabNav';
import TabButton from '../atoms/TabButton';
import DoctorTariffsForm from '../molecules/DoctorTariffsForm';
import DoctorGoogleSettings from '../molecules/DoctorGoogleSettings';
import DoctorScheduleSettings from './DoctorScheduleSettings';
import DoctorFiscalSettings from '../molecules/DoctorFiscalSettings';
import DoctorMessagesForm from '../molecules/DoctorMessagesForm';
import UserForm from './UserForm';
import { useDoctorFiscalController } from '../../controllers/useDoctorFiscalController';
import './DoctorEditModal.css';
import Icon from '../atoms/Icon';

const DoctorEditModal = ({
    isOpen,
    onClose,
    activeTab,
    onTabChange,
    data,
    settings,
    onChangeData,
    onSave,
    type = 'EDIT', // 'EDIT' or 'CREATE'

    // Schedule Props
    schedule,
    setSchedule,
    loadingSchedule,

    // Google Props
    connected,
    onConnectGoogle,
    onDisconnectGoogle,
    onVerifyGoogleEvents,
    onImportContacts,
    onResetSpreadsheet,
    t
}) => {
    const {
        generatedCsr,
        generatingCsr,
        showCsrInfo,
        generateCsr,
        hideCsrInfo,
        uploading,
        uploadCert,
        connectionStatus,
        statusDetails,
        testConnection
    } = useDoctorFiscalController(data.id);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={type === 'CREATE' ? (t('add_new_user') || 'Agregar Nuevo Médico') : t('edit_doctor_details')}
            size="lg"
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button onClick={onSave} variant="primary">
                        {type === 'CREATE' ? t('confirm') : t('save_changes')}
                    </Button>
                </>
            }
        >
            {type === 'EDIT' && (
                <TabNav className="doctor-edit-modal__tabs">
                    {[
                        { id: 'tariffs', icon: 'FINANCES', label: 'Tarifas' },
                        { id: 'schedule', icon: 'APPOINTMENTS', label: 'Horarios' },
                        { id: 'messages', icon: 'CHAT', label: 'Mensajes' },
                        { id: 'google', icon: 'LANGUAGE', label: 'Google' },
                        { id: 'fiscal', icon: 'RECEIPT_LONG', label: 'Fiscal' }
                    ].map(tab => (
                        <TabButton
                            key={tab.id}
                            isActive={activeTab === tab.id}
                            onClick={() => onTabChange(tab.id)}
                        >
                            <Icon name={tab.icon} size="sm" />
                            {tab.label}
                        </TabButton>
                    ))}
                </TabNav>
            )}

            {type === 'CREATE' && (
                <div className="doctor-edit-modal__content animate-fadeIn">
                    <UserForm
                        type="CREATE"
                        formData={data}
                        setFormData={onChangeData}
                    />
                </div>
            )}
            {type === 'EDIT' && (
                <div className="doctor-edit-modal__content animate-fadeIn">
                    {activeTab === 'tariffs' && (
                        <DoctorTariffsForm
                            data={data}
                            settings={settings}
                            onChange={onChangeData}
                            t={t}
                        />
                    )}

                    {activeTab === 'schedule' && (
                        <div className="doctor-edit-modal__schedule-config">
                            <div className="doctor-edit-modal__duration-grid">
                                <FormGroup label="Duración Turno (min)">
                                    <Input
                                        type="number"
                                        value={data.appointment_duration}
                                        onChange={e => onChangeData({ appointment_duration: e.target.value })}
                                    />
                                </FormGroup>
                                <FormGroup label="Descanso (min)">
                                    <Input
                                        type="number"
                                        value={data.break_duration}
                                        onChange={e => onChangeData({ break_duration: e.target.value })}
                                    />
                                </FormGroup>
                            </div>

                            <div className="doctor-edit-modal__overturn-section">
                                <h4 className="doctor-edit-modal__overturn-title">
                                    <Icon name="SCHEDULE" size="sm" /> {t('overturn_range_title') || 'Horario Sobreturnos (Fuera de Horario)'}
                                </h4>
                                <div className="doctor-edit-modal__overturn-grid">
                                    <FormGroup label={t('overturn_start_label') || 'Inicio Sobreturnos'}>
                                        <Input
                                            type="time"
                                            value={data.overturn_start_time}
                                            onChange={e => onChangeData({ overturn_start_time: e.target.value })}
                                        />
                                    </FormGroup>
                                    <FormGroup label={t('overturn_end_label') || 'Fin Sobreturnos'}>
                                        <Input
                                            type="time"
                                            value={data.overturn_end_time}
                                            onChange={e => onChangeData({ overturn_end_time: e.target.value })}
                                        />
                                    </FormGroup>
                                </div>
                                <div className="doctor-edit-modal__overturn-footer">
                                    <Switch
                                        label={t('force_hour_alignment_label') || "Coordinar con minuto cero (:00)"}
                                        checked={data.force_hour_alignment}
                                        onChange={val => onChangeData({ force_hour_alignment: val })}
                                    />
                                    <p className="doctor-edit-modal__overturn-help">
                                        {t('force_hour_alignment_help') || "Si un turno arranca 8:15, el siguiente será clavado a las 9:00, luego 10:00, etc."}
                                    </p>
                                </div>
                            </div>

                            <DoctorScheduleSettings
                                doctorId={data.id}
                                schedule={schedule}
                                setSchedule={setSchedule}
                                loading={loadingSchedule}
                            />
                        </div>
                    )}

                    {activeTab === 'messages' && (
                        <DoctorMessagesForm
                            data={data}
                            onChange={onChangeData}
                            settings={settings}
                            t={t}
                        />
                    )}

                    {activeTab === 'google' && (
                        <DoctorGoogleSettings
                            connected={connected}
                            onConnect={onConnectGoogle}
                            onDisconnect={onDisconnectGoogle}
                            onVerifyCalendar={onVerifyGoogleEvents}
                            onImportContacts={onImportContacts}
                            onResetSpreadsheet={onResetSpreadsheet}
                        />
                    )}

                    {activeTab === 'fiscal' && (
                        <DoctorFiscalSettings
                            data={data}
                            onChangeData={onChangeData}

                            generatedCsr={generatedCsr}
                            generatingCsr={generatingCsr}
                            showCsrInfo={showCsrInfo}
                            uploading={uploading}
                            connectionStatus={connectionStatus}
                            statusDetails={statusDetails}

                            onGenerateCsr={generateCsr}
                            onUploadCert={uploadCert}
                            onTestConnection={testConnection}
                            onHideCsrInfo={hideCsrInfo}
                        />
                    )}
                </div>
            )}
        </Modal >
    );
};

export default DoctorEditModal;
