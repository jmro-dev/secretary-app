import React, { useState } from 'react';
import { Modal } from '@/components/molecules/Modal';
import { TabButton } from '@/components/atoms/TabButton';
import { useLanguage } from '@/hooks/useLanguage';
import { usePatientHistoryController } from '@/features/patients/hooks/usePatientHistoryController';
import { Icon } from '@/components/atoms/Icon';
import { formatDate } from '@/utils/core/dateUtils';
import styles from './PatientHistoryModal.module.css';

/**
 * PatientHistoryModal Molecule (Executor).
 * Renders the medical history of a patient (appointments, prescriptions, licenses, requests).
 */
const DateTimeDisplay = ({ date }) => formatDate(date, { time: true });
const SimpleDateDisplay = ({ date }) => formatDate(date);

const PatientHistoryModalBase = ({ isOpen, onClose, patientId, patientName }) => {
    const { t } = useLanguage();
    const [activeTab, setActiveTab] = useState('appointments');
    const { history, loading } = usePatientHistoryController(patientId, isOpen);

    const baseClass = styles.PatientHistoryModal__root;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={`${t('medical_history')}: ${patientName}`}
            size="xl"
        >
            <div className={`${baseClass}__nav`}>
                <TabButton
                    isActive={activeTab === 'appointments'}
                    onClick={() => setActiveTab('appointments')}
                >
                    <Icon name="APPOINTMENTS" size="md" className="mr-1" />
                    {t('appointments')}
                </TabButton>
                <TabButton
                    isActive={activeTab === 'medical'}
                    onClick={() => setActiveTab('medical')}
                >
                    <Icon name="PRESCRIPTION" size="md" className="mr-1" />
                    {t('medical_records')}
                </TabButton>
            </div>

            <div className={`${baseClass}__body`}>
                {loading ? (
                    <div className={`${baseClass}__loading`}>{t('loading')}…</div>
                ) : (
                    <>
                        {activeTab === 'appointments' && (
                            <div className={`${baseClass}__list`}>
                                {history.appointments.length === 0 ? (
                                    <div className={`${baseClass}__empty`}>
                                        <Icon name="HISTORY" size="hero" tone="muted" />
                                        <p>{t('no_history')}</p>
                                    </div>
                                ) : (
                                    history.appointments.map(appt => (
                                        <article key={appt.id} className={`${baseClass}__item ${appt.status === 'cancelled' ? baseClass + '__item--cancelled' : ''}`}>
                                            <div className={`${baseClass}__item-header`}>
                                                <span className={`${baseClass}__date`}>
                                                    <Icon name="APPOINTMENTS" size="lg" className="mr-1" />
                                                    <DateTimeDisplay date={appt.appointment_date} />
                                                </span>
                                                <span className={`status-chip status-${appt.status}`}>{t(appt.status) || appt.status}</span>
                                            </div>
                                            <div className={`${baseClass}__doctor`}>
                                                <Icon name="DOCTORS" size="sm" />
                                                {t('doctor')}: {appt.doctor_name}
                                            </div>
                                            {appt.reason && (
                                                <div className={`${baseClass}__reason`}>
                                                    {appt.reason}
                                                </div>
                                            )}
                                            {appt.cancellation_reason && (
                                                <div className={`${baseClass}__cancellation`}>
                                                    <Icon name="REJECT" size="md" className="mr-2" />
                                                    {t('reason')}: {appt.cancellation_reason}
                                                </div>
                                            )}
                                            {appt.behavior_rating && (
                                                <div className={`${baseClass}__rating`}>
                                                    <Icon name="NEW" size="md" />
                                                    {t('rating')}: {appt.behavior_rating}/5
                                                </div>
                                            )}
                                        </article>
                                    ))
                                )}
                            </div>
                        )}

                        {activeTab === 'medical' && (
                            <div className={`${baseClass}__list--vertical`}>
                                {/* Prescriptions */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>
                                        <Icon name="PRESCRIPTION" size="lg" />
                                        {t('prescriptions')}
                                    </h4>
                                    {history.prescriptions.length === 0 ? (
                                        <p className={`${baseClass}__empty-record`}>{t('none')}</p>
                                    ) : (
                                        <div className={`${baseClass}__record-list`}>
                                            {history.prescriptions.map(p => (
                                                <div key={p.id} className={`${baseClass}__record ${baseClass}__record--rx`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span><DateTimeDisplay date={p.created_at || p.appointment_date} /></span>
                                                        <span className={`${baseClass}__doctor`}>
                                                            <Icon name="PROFILE" size="xs" />
                                                            {p.doctor_name}
                                                        </span>
                                                    </div>
                                                    <div className={`${baseClass}__record-text ${baseClass}__record-text--pre`}>{p.medications}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                {/* Requests */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>
                                        <Icon name="REQUESTS" size="lg" />
                                        {t('requests')}
                                    </h4>
                                    {history.requests.length === 0 ? (
                                        <p className={`${baseClass}__empty-record`}>{t('none')}</p>
                                    ) : (
                                        <div className={`${baseClass}__record-list`}>
                                            {history.requests.map(r => (
                                                <div key={r.id} className={`${baseClass}__record ${baseClass}__record--req`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span><DateTimeDisplay date={r.created_at} /></span>
                                                        <span className={`${baseClass}__record-type`}>{r.type}</span>
                                                    </div>
                                                    <div className={`${baseClass}__record-text`}>"{r.request_note}"</div>
                                                    <div className={`${baseClass}__record-status`}>
                                                        <Icon name="COMPLETED" size="xs" className="mr-1" />
                                                        {t(r.status)}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                {/* Licenses */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>
                                        <Icon name="LICENSE" size="lg" />
                                        {t('licenses')}
                                    </h4>
                                    {history.licenses.length === 0 ? (
                                        <p className={`${baseClass}__empty-record`}>{t('none')}</p>
                                    ) : (
                                        <div className={`${baseClass}__record-list`}>
                                            {history.licenses.map(l => (
                                                <div key={l.id} className={`${baseClass}__record ${baseClass}__record--lic`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span>
                                                            <Icon name="TODAY" size="xs" className="mr-1" />
                                                            <SimpleDateDisplay date={l.start_date} />
                                                        </span>
                                                        <span className={`${baseClass}__record-type`}>
                                                            {l.days_duration} {t('days')}
                                                        </span>
                                                    </div>
                                                    <div className={`${baseClass}__record-text`}>{l.diagnosis}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                {/* Files / Documents */}
                                <section className={`${baseClass}__section`}>
                                    <h4 className={`${baseClass}__section-title`}>
                                        <Icon name="DOCUMENTS" size="lg" />
                                        {t('documents')}
                                    </h4>
                                    {(!history.files || history.files.length === 0) ? (
                                        <p className={`${baseClass}__empty-record`}>{t('none')}</p>
                                    ) : (
                                        <div className={`${baseClass}__record-list`}>
                                            {history.files.map(f => (
                                                <div key={f.id} className={`${baseClass}__record`}>
                                                    <div className={`${baseClass}__record-header`}>
                                                        <span>
                                                            <Icon name={f.file_type?.includes('PDF') ? 'PICTURE_AS_PDF' : 'DESCRIPTION'} size="sm" className="mr-1" />
                                                            <strong>{f.file_name}</strong>
                                                        </span>
                                                        <span><SimpleDateDisplay date={f.created_at} /></span>
                                                    </div>
                                                    {f.description && <div className={`${baseClass}__record-text`}>{f.description}</div>}
                                                    <div className={`${styles.PatientHistoryModal__fileLinkWrap}`}>
                                                        <a href={f.file_url} target="_blank" rel="noreferrer" className={`${styles.PatientHistoryModal__fileLink}`}>
                                                            {t('view')} &rarr;
                                                        </a>
                                                    </div>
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

export const PatientHistoryModal = React.memo(PatientHistoryModalBase);