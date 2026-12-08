import React, { useState, useEffect } from 'react';
import Modal from './Modal';
import Button from '../atoms/Button';
import TabButton from '../atoms/TabButton';
import api from '../../api/axios';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../atoms/Icon';
import Badge from '../atoms/Badge';
import './PatientHistoryModal.css';

const PatientHistoryModal = ({ isOpen, onClose, patientId, patientName }) => {
    const { t } = useLanguage();
    const [activeTab, setActiveTab] = useState('appointments');
    const [loading, setLoading] = useState(true);

    const [history, setHistory] = useState({
        appointments: [],
        prescriptions: [],
        licenses: [],
        requests: []
    });

    useEffect(() => {
        if (isOpen && patientId) {
            fetchHistory();
        }
    }, [isOpen, patientId]);

    const fetchHistory = async () => {
        setLoading(true);
        try {
            const [apptRes, prescRes, licRes, reqRes] = await Promise.all([
                api.get(`/appointments?patientId=${patientId}`),
                api.get(`/medical/prescriptions?patientId=${patientId}`),
                api.get(`/medical/licenses?patientId=${patientId}`),
                api.get(`/medical/requests?patientId=${patientId}`)
            ]);

            setHistory({
                appointments: apptRes.data,
                prescriptions: prescRes.data,
                licenses: licRes.data,
                requests: reqRes.data
            });
        } catch (err) {
            console.error("Failed to fetch patient history", err);
        } finally {
            setLoading(false);
        }
    };

    const formatDate = (dateStr) => {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        return d.toLocaleDateString('es-AR') + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    if (!isOpen) return null;

    const baseClass = 'patient-history';

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={`${t('medical_history') || 'Historia Clínica'}: ${patientName}`}
            size="lg"
        >
            <div className={`${baseClass}__nav`}>
                <TabButton
                    isActive={activeTab === 'appointments'}
                    onClick={() => setActiveTab('appointments')}
                >
                    <Icon name="APPOINTMENTS" size="1.1rem" className="mr-1" />
                    {t('appointments') || 'Turnos'}
                </TabButton>
                <TabButton
                    isActive={activeTab === 'medical'}
                    onClick={() => setActiveTab('medical')}
                >
                    <Icon name="PRESCRIPTION" size="1.1rem" className="mr-1" />
                    {t('medical_records') || 'Registros Médicos'}
                </TabButton>
            </div>

            <div className={`${baseClass}__body`}>
                {loading ? (
                    <div className="text-center p-8 text-muted">{t('loading')}...</div>
                ) : (
                    <>
                        {activeTab === 'appointments' && (
                            <div className={`${baseClass}__list`}>
                                {history.appointments.length === 0 ? (
                                    <p className="text-muted italic p-4 text-center">{t('no_history')}</p>
                                ) : (
                                    history.appointments.map(appt => (
                                        <div key={appt.id} className={`${baseClass}__item ${appt.status === 'cancelled' ? baseClass + '__item--cancelled' : ''}`}>
                                            <div className={`${baseClass}__item-header`}>
                                                <span className={`${baseClass}__date`}>{formatDate(appt.appointment_date)}</span>
                                                <Badge variant={appt.status}>{t(appt.status) || appt.status}</Badge>
                                            </div>
                                            <div className={`${baseClass}__doctor`}>
                                                Dr. {appt.doctor_name}
                                            </div>
                                            {appt.reason && (
                                                <div className={`${baseClass}__reason`}>
                                                    "{appt.reason}"
                                                </div>
                                            )}
                                            {appt.cancellation_reason && (
                                                <div className={`${baseClass}__cancellation`}>
                                                    <Icon name="REJECT" size="0.9rem" className="mr-1" />
                                                    {t('reason')}: {appt.cancellation_reason}
                                                </div>
                                            )}
                                            {appt.behavior_rating && (
                                                <div className="text-xs mt-2 text-blue-600 font-bold">
                                                    <Icon name="NEW" size="0.9rem" className="mr-1" />
                                                    {t('rating')}: {appt.behavior_rating}/5
                                                </div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        )}

                        {activeTab === 'medical' && (
                            <div className={`${baseClass}__list`}>
                                {/* Prescriptions */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>{t('prescriptions') || 'Recetas'}</h4>
                                    {history.prescriptions.length === 0 ? (
                                        <p className="text-xs text-muted italic ml-2">{t('none') || 'Ninguna'}</p>
                                    ) : (
                                        <div className="flex-col gap-2">
                                            {history.prescriptions.map(p => (
                                                <div key={p.id} className={`${baseClass}__record ${baseClass}__record--rx`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span>{formatDate(p.created_at || p.appointment_date)}</span>
                                                        <span>Dr. {p.doctor_name}</span>
                                                    </div>
                                                    <div className="mt-1 whitespace-pre-wrap">{p.medications}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                {/* Requests */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>{t('requests') || 'Solicitudes'}</h4>
                                    {history.requests.length === 0 ? (
                                        <p className="text-xs text-muted italic ml-2">{t('none') || 'Ninguna'}</p>
                                    ) : (
                                        <div className="flex-col gap-2">
                                            {history.requests.map(r => (
                                                <div key={r.id} className={`${baseClass}__record ${baseClass}__record--req`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span>{formatDate(r.created_at)}</span>
                                                        <span className={`${baseClass}__record-type`}>{r.type}</span>
                                                    </div>
                                                    <div className="mt-1">"{r.request_note}"</div>
                                                    <div className="text-xs opacity-70 text-right mt-1">{t(r.status)}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                {/* Licenses */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>{t('licenses') || 'Licencias Médicas'}</h4>
                                    {history.licenses.length === 0 ? (
                                        <p className="text-xs text-muted italic ml-2">{t('none') || 'Ninguna'}</p>
                                    ) : (
                                        <div className="flex-col gap-2">
                                            {history.licenses.map(l => (
                                                <div key={l.id} className={`${baseClass}__record ${baseClass}__record--lic`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span>Desde: {new Date(l.start_date).toLocaleDateString('es-AR')}</span>
                                                        <span>{l.days_duration} {t('days') || 'Días'}</span>
                                                    </div>
                                                    <div className="mt-1 italic">{l.diagnosis}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
};

export default PatientHistoryModal;
