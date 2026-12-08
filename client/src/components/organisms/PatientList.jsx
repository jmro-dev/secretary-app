import React from 'react';
import Button from '../atoms/Button';
import Badge from '../atoms/Badge';
import Icon from '../atoms/Icon';
import { formatMoney } from '../../utils/format';
import './PatientList.css';

const PatientList = ({
    patients,
    institutions = [],
    onViewDetails,
    onOpenDebt,
    onToggleRating,
    t,
    calculateFinancialRating,
    calculateAttendanceRating
}) => {

    const renderStars = (rating, colorClass) => {
        return (
            <div className={`rating-item__stars rating-item__stars--${colorClass}`}>
                {[1, 2, 3, 4, 5].map(s => (
                    <Icon
                        key={s}
                        name={s <= (rating || 5) ? 'star' : 'star_outline'}
                        size="14px"
                    />
                ))}
            </div>
        );
    };

    if (patients.length === 0) {
        return (
            <div className="patient-list__empty">
                <p className="patient-list__empty-text">{t('no_patients_found') || "No patients found"}</p>
            </div>
        );
    }

    return (
        <div className="patient-list-container">
            <table className="patient-table table-base">
                <thead>
                    <tr>
                        <th>{t('patient')}</th>
                        <th>{t('identification')} / OS</th>
                        <th>{t('contact')}</th>
                        <th>{t('ratings')}</th>
                        <th>{t('debt')}</th>
                        <th className="patient-table__actions">{t('actions')}</th>
                    </tr>
                </thead>
                <tbody>
                    {institutions.filter(inst => Number(inst.total_debt) > 0).map(inst => (
                        <tr key={`inst-${inst.id}`} className="patient-table__row patient-table__row--institution cursor-default hover:bg-transparent">
                            <td>
                                <div className="patient-table__name-cell flex items-center gap-2">
                                    <Icon name="account_balance" size="1.1rem" className="text-amber-600" />
                                    <span className="font-semibold text-amber-700">
                                        [INSTITUCIÓN] {inst.name}
                                    </span>
                                </div>
                            </td>
                            <td>
                                <span className="text-xs text-slate-500">{t('institution_debt') || 'Deuda Institucional'}</span>
                            </td>
                            <td></td>
                            <td></td>
                            <td>
                                <Badge variant="warning">{formatMoney(inst.total_debt)}</Badge>
                            </td>
                            <td className="patient-table__actions">
                                <Button
                                    size="sm-compact"
                                    variant="link"
                                    to={`/institutions`}
                                    onClick={(e) => e.stopPropagation()}
                                    icon={<Icon name="arrow_forward" size="1rem" />}
                                >
                                    {t('go') || 'Ir'}
                                </Button>
                            </td>
                        </tr>
                    ))}

                    {institutions.filter(inst => Number(inst.total_debt) > 0).length > 0 && (
                        <tr className="patient-table__row--divider hover:bg-transparent">
                            <td colSpan={6} className="py-2"><hr className="border-t border-slate-200" /></td>
                        </tr>
                    )}

                    {patients.map(p => (
                        <tr
                            key={p.id}
                            onClick={() => onViewDetails(p.id)}
                            className="patient-table__row"
                        >
                            <td>
                                <div className="patient-table__name-cell">
                                    <strong className="patient-table__name">
                                        {p.full_name}
                                    </strong>
                                    {p.is_new_patient === 1 && <Badge variant="blue" size="sm">NEW</Badge>}
                                </div>
                            </td>
                            <td>
                                <div className="patient-table__id-info">
                                    {p.dni && <span><span className="patient-table__id-label">DNI:</span> {p.dni}</span>}
                                    {(p.insurance_name || p.insurance) && <span><span className="patient-table__id-label">OS:</span> {p.insurance_name || p.insurance}</span>}
                                </div>
                            </td>
                            <td>
                                <div className="patient-table__contact-info">
                                    {p.phone ? (
                                        <div className="patient-table__contact-row">
                                            <Button
                                                to={`https://wa.me/${p.phone.replace(/[^0-9]/g, '')}`}
                                                target="_blank"
                                                variant="whatsapp"
                                                size="sm-compact"
                                                className="patient-table__whatsapp-btn"
                                                onClick={(e) => e.stopPropagation()}
                                                title="WhatsApp"
                                                icon={<Icon name="send" size="1.1rem" />}
                                            />
                                            <Button
                                                to={`tel:${p.phone.replace(/[^0-9+]/g, '')}`}
                                                variant="phone"
                                                size="sm"
                                                className="patient-table__contact-link"
                                                onClick={(e) => e.stopPropagation()}
                                                title="Llamar"
                                                icon={<Icon name="call" size="0.9rem" />}
                                            >
                                                {p.phone}
                                            </Button>
                                        </div>
                                    ) : <div className="patient-table__no-contact">{t('no_phone_short')}</div>}

                                    {p.email && (
                                        <Button
                                            to={`mailto:${p.email}`}
                                            variant="link"
                                            size="sm"
                                            className="patient-table__contact-link--email"
                                            onClick={(e) => e.stopPropagation()}
                                            icon={<Icon name="mail" size="0.9rem" />}
                                        >
                                            {p.email}
                                        </Button>
                                    )}
                                </div>
                            </td>
                            <td>
                                <div className="rating-group">
                                    <div className="rating-item" title={`${t('rating_financial_tooltip')}\nDeuda Actual: ${formatMoney(p.total_debt)}`}>
                                        <span className="rating-item__label">FIN</span>
                                        {renderStars(calculateFinancialRating(Number(p.total_debt)), 'gold')}
                                    </div>
                                    <div className="rating-item" title={`${t('rating_attendance_tooltip')}\nResumen: ${p.total_appointments - p.missed_appointments}/${p.total_appointments}`}>
                                        <span className="rating-item__label">ASIST</span>
                                        {renderStars(calculateAttendanceRating(p.total_appointments, p.missed_appointments), 'blue')}
                                    </div>
                                    <div
                                        className="rating-item rating-item--interactive"
                                        onClick={(e) => onToggleRating(e, p.id, p.behavior_rating)}
                                        title={`${t('rating_behavior_tooltip')}\nCalificación: ${p.behavior_rating || 5}/5 (Click para cambiar)`}
                                    >
                                        <span className="rating-item__label">COND</span>
                                        {renderStars(p.behavior_rating, 'pink')}
                                    </div>
                                </div>
                            </td>
                            <td>
                                {Number(p.total_debt) > 0 ? (
                                    <Button
                                        size="sm-compact"
                                        variant="warning"
                                        onClick={(e) => onOpenDebt(e, p.id, p.total_debt)}
                                        className="patient-table__debt-badge"
                                        icon={<Icon name="payments" size="1rem" />}
                                    >
                                        {formatMoney(p.total_debt)}
                                    </Button>
                                ) : (
                                    <span className="patient-table__zero-debt">{formatMoney(0)}</span>
                                )}
                            </td>
                            <td className="patient-table__actions">
                                <Button
                                    variant="info"
                                    size="sm-compact"
                                    className="patient-table__view-btn"
                                    icon={<Icon name="badge" />}
                                >
                                    {t('view_details') || 'Ficha'}
                                </Button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

export default React.memo(PatientList);
