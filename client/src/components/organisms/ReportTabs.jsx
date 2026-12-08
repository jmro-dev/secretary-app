import React from 'react';
import TabButton from '../atoms/TabButton';
import TabNav from '../molecules/TabNav';
import Icon from '../atoms/Icon';

const ReportTabs = ({ activeTab, onTabChange, t }) => {
    return (
        <TabNav className="mb-6">
            <TabButton
                isActive={activeTab === 'appointments'}
                onClick={() => onTabChange('appointments')}
                icon={<Icon name="APPOINTMENTS" size="md" />}
            >
                {t('appointment_reports') || 'Reporte de Turnos'}
            </TabButton>
            <TabButton
                isActive={activeTab === 'prescriptions'}
                onClick={() => onTabChange('prescriptions')}
                icon={<Icon name="PRESCRIPTION" size="md" />}
            >
                {t('prescription_reports') || 'Reporte de Recetas'}
            </TabButton>
            <TabButton
                isActive={activeTab === 'licenses'}
                onClick={() => onTabChange('licenses')}
                icon={<Icon name="LICENSE" size="md" />}
            >
                {t('license_reports') || 'Reporte de Licencias'}
            </TabButton>
            <TabButton
                isActive={activeTab === 'certificates'}
                onClick={() => onTabChange('certificates')}
                icon={<Icon name="CERTIFICATE" size="md" />}
            >
                {t('certificate_reports') || 'Reporte de Certificados'}
            </TabButton>
            <TabButton
                isActive={activeTab === 'balance'}
                onClick={() => onTabChange('balance')}
                icon={<Icon name="STATS" size="md" />}
            >
                {t('balance_report') || 'Balance General'}
            </TabButton>
        </TabNav>
    );
};

export default ReportTabs;
