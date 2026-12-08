import React from 'react';
import { CHANNEL_LABELS, DEBT_ORIGIN_LABELS } from '../../utils/financeLabels';
import { formatMoney } from '../../utils/format';
import './FinanceSummary.css';

/**
 * Resumen de hoy / mes / año y deuda real. Viene armado de la base (v_finance_summary y
 * v_debt_summary con debt_state = 'owed': solo lo que se debe de verdad).
 */
const PERIODS = [
    { key: 'today', label: 'Hoy' },
    { key: 'month', label: 'Este mes' },
    { key: 'year', label: 'Este año' }
];

const FinanceSummary = ({ summary }) => {
    if (!summary) return null;
    const { totals, by_channel: byChannel, debt } = summary;

    return (
        <section className="finance-summary">
            {PERIODS.map(p => {
                const channels = byChannel.filter(c => c[`income_${p.key}`] > 0.01);
                return (
                    <article key={p.key} className="finance-summary__card">
                        <h4 className="finance-summary__title">{p.label}</h4>
                        <div className="finance-summary__main">{formatMoney(totals[`income_${p.key}`])}</div>
                        <div className="finance-summary__caption">cobrado</div>
                        {channels.length > 1 && (
                            <ul className="finance-summary__list">
                                {channels.map(c => (
                                    <li key={c.channel}>
                                        <span>{CHANNEL_LABELS[c.channel] || c.channel}</span>
                                        <span>{formatMoney(c[`income_${p.key}`])}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <dl className="finance-summary__extra">
                            <div><dt>Gastos</dt><dd>{formatMoney(totals[`expense_${p.key}`])}</dd></div>
                            <div><dt>Entregado</dt><dd>{formatMoney(totals[`delivered_${p.key}`])}</dd></div>
                        </dl>
                    </article>
                );
            })}
            <article className="finance-summary__card finance-summary__card--debt">
                <h4 className="finance-summary__title">Deuda</h4>
                <div className="finance-summary__main">{formatMoney(debt.amount)}</div>
                <div className="finance-summary__caption">
                    {debt.items} {debt.items === 1 ? 'cobro que se debe' : 'cobros que se deben'} (sin turnos por venir ni cancelados)
                </div>
                {debt.by_origin.length > 0 && (
                    <ul className="finance-summary__list">
                        {debt.by_origin.map(d => (
                            <li key={d.origin}>
                                <span>{DEBT_ORIGIN_LABELS[d.origin] || d.origin}</span>
                                <span>{formatMoney(d.amount)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </article>
        </section>
    );
};

export default FinanceSummary;
