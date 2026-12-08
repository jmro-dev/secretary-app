import React, { useMemo, useState } from 'react';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import { CHANNEL_LABELS, formatDay } from '../../utils/financeLabels';
import { formatMoney } from '../../utils/format';
import './FinanceCashPanel.css';

/**
 * Caja actual por médico y medio de pago, y los días con plata sin entregar.
 * Números de la base: v_cash_box y v_cash_pending_closures (las entregas cubren primero lo más viejo,
 * así que la suma de los días sin cerrar es la caja).
 */
const FinanceCashPanel = ({ cash, loading, error, busy, onDeliver, onCloseUntil, onRetry }) => {
    const [showDays, setShowDays] = useState(false);
    const today = cash.today;

    // Agrupa por médico lo que llega de la base.
    const doctors = useMemo(() => {
        const map = new Map();
        cash.boxes.forEach(b => {
            if (!map.has(b.doctor_id)) map.set(b.doctor_id, { id: b.doctor_id, name: b.doctor_name, boxes: [], days: [] });
            map.get(b.doctor_id).boxes.push(b);
        });
        cash.pending_days.forEach(d => {
            if (!map.has(d.doctor_id)) map.set(d.doctor_id, { id: d.doctor_id, name: d.doctor_name, boxes: [], days: [] });
            map.get(d.doctor_id).days.push(d);
        });
        return Array.from(map.values());
    }, [cash]);

    const totalDays = cash.pending_days.length;

    if (loading && !cash.boxes.length) return <div className="finance-cash finance-cash--empty">Cargando la caja…</div>;
    if (error) {
        return (
            <div className="finance-cash finance-cash--error">
                <span>{error}</span>
                <Button size="sm" variant="secondary" onClick={onRetry}>Reintentar</Button>
            </div>
        );
    }
    if (!doctors.length) return <div className="finance-cash finance-cash--empty">No hay movimientos de caja.</div>;

    return (
        <section className="finance-cash">
            {doctors.map(doc => {
                const visible = doc.boxes.filter(b => Math.abs(b.balance) > 0.01 || b.days_pending > 0);
                const toDeliver = visible.reduce((acc, b) => acc + Math.max(b.balance, 0), 0);
                return (
                    <article key={doc.id} className="finance-cash__doctor">
                        <header className="finance-cash__doctor-header">
                            <div>
                                <h3 className="finance-cash__doctor-name">Caja de {doc.name}</h3>
                                <span className="finance-cash__muted">
                                    {toDeliver > 0.01 ? `${formatMoney(toDeliver)} sin entregar` : 'Caja al día'}
                                </span>
                            </div>
                            {toDeliver > 0.01 && (
                                <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={busy}
                                    icon={<Icon name="payments" size="1rem" />}
                                    onClick={() => onCloseUntil({ doctorId: doc.id, doctorName: doc.name, until: today, channel: null, amount: toDeliver })}
                                >
                                    Cerrar todo hasta hoy
                                </Button>
                            )}
                        </header>

                        {visible.length > 0 && (
                            <ul className="finance-cash__channels">
                                {visible.map(b => (
                                    <li key={b.channel} className="finance-cash__channel">
                                        <span className="finance-cash__channel-name">{CHANNEL_LABELS[b.channel] || b.channel}</span>
                                        <span className={`finance-cash__amount ${b.balance < -0.01 ? 'finance-cash__amount--negative' : ''}`}>
                                            {formatMoney(b.balance)}
                                        </span>
                                        <span className="finance-cash__muted finance-cash__since">
                                            {b.balance < -0.01
                                                ? 'Se entregó de más'
                                                : b.days_pending > 0
                                                    ? `${b.days_pending} ${b.days_pending === 1 ? 'día' : 'días'} sin entregar, desde el ${formatDay(b.oldest_pending_day)}`
                                                    : 'Entregado'}
                                        </span>
                                        <span className="finance-cash__actions">
                                            {b.balance > 0.01 && (
                                                <>
                                                    <Button size="sm-compact" variant="secondary" disabled={busy}
                                                        onClick={() => onDeliver({ doctor_id: doc.id, doctor_name: doc.name, channel: b.channel, balance: b.balance })}>
                                                        Entregar monto…
                                                    </Button>
                                                    <Button size="sm-compact" variant="secondary" disabled={busy}
                                                        onClick={() => onCloseUntil({ doctorId: doc.id, doctorName: doc.name, until: today, channel: b.channel, amount: b.balance })}>
                                                        Cerrar hasta hoy
                                                    </Button>
                                                </>
                                            )}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {showDays && doc.days.length > 0 && (
                            <table className="finance-cash__days">
                                <thead>
                                    <tr>
                                        <th>Día</th>
                                        <th>Medio</th>
                                        <th className="finance-cash__num">Cobrado</th>
                                        <th className="finance-cash__num">Gastos</th>
                                        <th className="finance-cash__num">Falta entregar</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {doc.days.map(d => {
                                        // Lo que se entrega al cerrar hasta este día: este y los anteriores del mismo medio.
                                        const amount = doc.days
                                            .filter(x => x.channel === d.channel && x.date <= d.date)
                                            .reduce((acc, x) => acc + x.to_deliver, 0);
                                        return (
                                            <tr key={`${d.date}-${d.channel}`}>
                                                <td>{d.is_today ? 'Hoy' : formatDay(d.date)}</td>
                                                <td>{CHANNEL_LABELS[d.channel] || d.channel}</td>
                                                <td className="finance-cash__num">{formatMoney(d.income)}</td>
                                                <td className="finance-cash__num">{d.expense ? formatMoney(d.expense) : '-'}</td>
                                                <td className="finance-cash__num finance-cash__strong">{formatMoney(d.to_deliver)}</td>
                                                <td className="finance-cash__num">
                                                    <Button size="sm-compact" variant="ghost" disabled={busy}
                                                        title="Registra como entregado este día y los anteriores de este medio"
                                                        onClick={() => onCloseUntil({ doctorId: doc.id, doctorName: doc.name, until: d.date, channel: d.channel, amount })}>
                                                        Cerrar hasta acá
                                                    </Button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </article>
                );
            })}

            {totalDays > 0 && (
                <button type="button" className="finance-cash__toggle" onClick={() => setShowDays(v => !v)}>
                    <Icon name={showDays ? 'expand_less' : 'expand_more'} size="1.1rem" />
                    {showDays ? 'Ocultar días sin entregar' : `Ver días sin entregar (${totalDays})`}
                </button>
            )}
        </section>
    );
};

export default FinanceCashPanel;
