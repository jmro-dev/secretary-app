import React, { useState, useEffect } from 'react';
import api from '../../api/axios';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import PatientInfoBlock from '../molecules/PatientInfoBlock';
import PatientHistoryTable from '../molecules/PatientHistoryTable';
import PatientFinancialSidebar from '../molecules/PatientFinancialSidebar';
import PatientPrintableView from './PatientPrintableView';
import './PatientDetailsView.css';

const PatientDetailsView = ({
    details,
    t,
    user,
    onBack,
    onEdit,
    onDelete,
    onGenerateQR,
    onGeneratePrescriptionLink,
    onToggleNew,
    onPayDebt,
    children
}) => {
    const [isCleanView, setIsCleanView] = useState(false);
    const [chronicMeds, setChronicMeds] = useState([]);
    const [recentRequests, setRecentRequests] = useState([]);

    useEffect(() => {
        if (!details.id) return;
        
        api.get(`/medical/patients/${details.id}/medications`)
            .then(res => setChronicMeds(res.data))
            .catch(err => console.error("Error fetching chronic meds:", err));

        api.get(`/medical/requests?patientId=${details.id}`)
            .then(res => {
                const prescriptions = res.data.filter(r => r.type === 'prescription');
                setRecentRequests(prescriptions);
            })
            .catch(err => console.error("Error fetching requests:", err));
    }, [details.id]);

    if (isCleanView) {
        return (
            <PatientPrintableView 
                details={details} 
                chronicMeds={chronicMeds} 
                recentRequests={recentRequests} 
                onClose={() => setIsCleanView(false)} 
                t={t}
            />
        );
    }

    return (
        <>
            <div className="patient-details animate-fadeIn no-print-section">
                <header className="patient-details__header">
                    <Button variant="secondary" onClick={onBack}>
                        &larr; {t('back_to_list')}
                    </Button>
                    <div className="config-flex config-flex--gap-2">
                        <Button 
                            size="sm" 
                            variant="ghost" 
                            onClick={() => setIsCleanView(true)} 
                            icon={<Icon name="PRINT" size="sm" />}
                            className="no-print"
                        >
                            {t('print') || 'Imprimir'}
                        </Button>
                        {user.role === 'secretary' && (
                            <Button
                                size="sm"
                                variant={details.is_new_patient ? 'primary' : 'secondary'}
                                onClick={() => onToggleNew(details.id)}
                                icon={details.is_new_patient ? <Icon name="NEW" size="sm" /> : <Icon name="PROFILE" size="sm" />}
                            >
                                {details.is_new_patient ? t('new_patient') : t('existing_patient')}
                            </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={onEdit} icon={<Icon name="EDIT" size="sm" />}>
                            {t('edit_info')}
                        </Button>
                    </div>
                </header>

                <h1 className="patient-details__title">{details.full_name}</h1>

                <div className="patient-details__grid">
                    {/* Main Content Area */}
                    <div className="patient-details__main">
                        <PatientInfoBlock
                            details={details}
                            t={t}
                            onGeneratePrescriptionLink={onGeneratePrescriptionLink}
                        />

                        <PatientHistoryTable
                            details={details}
                            t={t}
                            onPayDebt={onPayDebt}
                        />

                        {children}
                    </div>

                    {/* Sidebar Info Area */}
                    <PatientFinancialSidebar
                        details={details}
                        t={t}
                        user={user}
                        onPayDebt={onPayDebt}
                        onGenerateQR={onGenerateQR}
                        onGeneratePrescriptionLink={onGeneratePrescriptionLink}
                        onDelete={onDelete}
                    />
                </div>
            </div>

        </>
    );
};

export default PatientDetailsView;

