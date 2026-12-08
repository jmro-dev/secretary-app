import React from 'react';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import { formatMoney } from '../../utils/format';

/**
 * InstitutionSummary Molecule.
 * Displays key financial metrics and controls for institution reports.
 */
const InstitutionSummary = ({
    report,
    showPendingOnly,
    setShowPendingOnly,
    selectedAmount = 0,
    onPayClick,
    t
}) => {
    if (!report) return null;

    return (
        <div className="inst-header-bar animate-fadeIn">
            <div className="inst-stats">
                <div className="inst-stat-item">
                    <div className="inst-stat-icon inst-stat-icon--blue">
                        <Icon name="HISTORY" size="lg" />
                    </div>
                    <div>
                        <p className="inst-stat-label">{t('historical_total')}</p>
                        <p className="inst-stat-value">{formatMoney(report.total_amount || 0)}</p>
                    </div>
                </div>
                <div className="inst-stat-item">
                    <div className="inst-stat-icon inst-stat-icon--red">
                        <Icon name="PENDING" size="lg" />
                    </div>
                    <div>
                        <p className="inst-stat-label">{t('pending')}</p>
                        <p className="inst-stat-value inst-stat-value--red">{formatMoney(report.total_pending || 0)}</p>
                    </div>
                </div>
                <div className="inst-stat-item">
                    <div className="inst-stat-icon inst-stat-icon--orange">
                        <Icon name="PENDING_ACTIONS" size="lg" />
                    </div>
                    <div>
                        <p className="inst-stat-label">{t('unpaid_count')}</p>
                        <p className="inst-stat-value">
                            {report.transactions.filter(tr => {
                                const paymentLower = (tr.payment_status || '').toLowerCase();
                                const statusLower = (tr.appointment_status || '').toLowerCase();
                                const done = ['completed', 'attended', 'arrived', 'absent'].includes(statusLower);
                                return paymentLower === 'pending' && (!tr.appointment_id || done);
                            }).length}
                        </p>
                    </div>
                </div>
                {selectedAmount > 0 && (
                    <div className="inst-stat-item" style={{ border: '2px solid #38bdf8' }}>
                        <div className="inst-stat-icon inst-stat-icon--green">
                            <Icon name="CONFIRMED" size="lg" />
                        </div>
                        <div>
                            <p className="inst-stat-label">A Cobrar</p>
                            <p className="inst-stat-value" style={{ color: '#16a34a' }}>{formatMoney(selectedAmount)}</p>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default InstitutionSummary;
