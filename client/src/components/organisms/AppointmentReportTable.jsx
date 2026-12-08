
import React from 'react';
import { parseDate } from '../../utils/dateUtils';
import Badge from '../atoms/Badge';
import { formatMoney } from '../../utils/format';
import './AppointmentReportTable.css';
import Icon from '../atoms/Icon';

const AppointmentReportTable = ({ data, t }) => {
    const list = Array.isArray(data?.appointments) ? data.appointments : (Array.isArray(data) ? data : []);

    if (!list || list.length === 0) {
        return <div className="report-table-empty">{t('no_data_to_display')}</div>;
    }

    // Calculate summary by day and payment method
    const dailySummary = list.map(dayGroup => {
        let cash = 0;
        let others = 0;
        let total = 0;

        dayGroup.appointments.forEach(appt => {
            const paidAmount = Number(appt.monto_pagado || 0);
            const cashAmount = Number(appt.monto_efectivo || 0);

            cash += cashAmount;
            others += (paidAmount - cashAmount);
            total += paidAmount;
        });

        return {
            date: dayGroup.date,
            cash,
            others,
            total,
            is_weekend: dayGroup.is_weekend,
            is_holiday: dayGroup.is_holiday
        };
    });

    const monthlyTotalCash = dailySummary.reduce((acc, day) => acc + day.cash, 0);
    const monthlyTotalOthers = dailySummary.reduce((acc, day) => acc + day.others, 0);
    const monthlyTotal = dailySummary.reduce((acc, day) => acc + day.total, 0);

    // Helper to get day of week
    const getDayOfWeek = (dateStr) => {
        const d = parseDate(dateStr);
        if (!d) return '';
        const dayIdx = d.getDay();
        const days = [
            t('sunday_short') || 'Dom',
            t('monday_short') || 'Lun',
            t('tuesday_short') || 'Mar',
            t('wednesday_short') || 'Mié',
            t('thursday_short') || 'Jue',
            t('friday_short') || 'Vie',
            t('saturday_short') || 'Sáb'
        ];
        return days[dayIdx];
    };

    return (
        <div className="appointment-report">
            {/* Summary Table */}
            <div className="appointment-report__summary">
                <h3 className="appointment-report__summary-title">{t('daily_summary')}</h3>
                <table className="appointment-report__table appointment-report__table--summary">
                    <thead>
                        <tr>
                            <th>{t('date_label')}</th>
                            <th className="text-right">{t('cash_cash_only')}</th>
                            <th className="text-right">{t('other_methods')}</th>
                            <th className="text-right">{t('daily_total')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {dailySummary.map((day, idx) => (
                            <tr key={idx} className={`appointment-report__row ${day.is_weekend ? 'appointment-report__row--weekend' : ''} ${day.is_holiday ? 'appointment-report__row--holiday' : ''}`}>
                                <td>
                                    {day.date}
                                    {day.is_holiday && <span className="appointment-report__tag-small"><Icon name="CELEBRATION" size="xs" /></span>}
                                    {day.is_weekend && !day.is_holiday && <span className="appointment-report__tag-small"><Icon name="APPOINTMENTS" size="xs" /></span>}
                                    <span className="appointment-report__day-name"> {getDayOfWeek(day.date)}</span>
                                </td>
                                <td className="text-right">{formatMoney(day.cash)}</td>
                                <td className="text-right">{formatMoney(day.others)}</td>
                                <td className="text-right" style={{ fontWeight: 'bold' }}>
                                    {formatMoney(day.total)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr className="appointment-report__footer-subtotal">
                            <td>{t('monthly_cash_total')}</td>
                            <td colSpan="3" className="text-right">
                                {formatMoney(monthlyTotalCash)}
                            </td>
                        </tr>
                        <tr className="appointment-report__footer-subtotal">
                            <td>{t('monthly_others_total')}</td>
                            <td colSpan="3" className="text-right">
                                {formatMoney(monthlyTotalOthers)}
                            </td>
                        </tr>
                        <tr className="appointment-report__footer">
                            <td>{t('monthly_accumulated_total')}</td>
                            <td colSpan="3" className="text-right">
                                {formatMoney(monthlyTotal)}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            {/* Detailed Daily Breakdown */}
            <div className="table-responsive">
                <table className="appointment-report__table">
                    <thead>
                        <tr>
                            <th>{t('date_label')}</th>
                            <th>{t('detail')}</th>
                            <th>{t('patient')}</th>
                            <th>{t('time')}</th>
                            <th>{t('status')}</th>
                            <th>{t('payment')}</th>
                            <th>{t('amount')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {list.map((dayGroup, idx) => (
                            <React.Fragment key={idx}>
                                <tr className={`appointment-report__day-header ${dayGroup.is_weekend ? 'appointment-report__day-header--weekend' : ''} ${dayGroup.is_holiday ? 'appointment-report__day-header--holiday' : ''}`}>
                                    <td colSpan="7">
                                        <Icon name="APPOINTMENTS" size="sm" /> {dayGroup.date}
                                        {dayGroup.is_holiday && <span className="appointment-report__holiday-tag"><Icon name="CELEBRATION" size="sm" /> {dayGroup.holiday_description}</span>}
                                        {dayGroup.is_weekend && !dayGroup.is_holiday && <span style={{ marginLeft: '8px', fontSize: '0.7em', opacity: 0.7 }}>({t('weekend_short') || 'Finde'})</span>}
                                    </td>
                                </tr>
                                {dayGroup.appointments.map((appt, i) => (
                                    <tr key={`${idx}-${i}`} className={`appointment-report__row ${appt.is_overturn ? 'appointment-report__row--overturn' : ''}`}>
                                        <td className="appointment-report__cell-day">{appt.dia}</td>
                                        <td>
                                            {appt.info}
                                            {appt.is_overturn && <Badge variant="blue" size="sm" className="ml-2">{t('overturn') || 'Sobreturno'}</Badge>}
                                        </td>
                                        <td className="appointment-report__cell-patient">{appt.nombre}</td>
                                        <td className="appointment-report__cell-time">{appt.hora}</td>
                                        <td>
                                            <Badge variant={appt.asistencia} size="sm">
                                                {t(appt.asistencia) || appt.asistencia}
                                            </Badge>
                                        </td>
                                        <td>
                                            <div className="appointment-report__payment-info">
                                                <Badge variant={appt.pago} size="sm">
                                                    {t(appt.pago) || appt.pago}
                                                </Badge>
                                                {appt.metodos_pago && (
                                                    <span className="appointment-report__methods">
                                                        {appt.metodos_pago}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="appointment-report__cell-amount">
                                            {Number(appt.monto_pagado) > 0 ? formatMoney(appt.monto_pagado) : '-'}
                                        </td>
                                    </tr>
                                ))}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default AppointmentReportTable;
