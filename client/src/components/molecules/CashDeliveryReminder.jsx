import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import { financeService } from '../../services/financeService';
import { getApiErrorMessage } from '../../utils/apiError';
import { formatMoney } from '../../utils/format';
import './CashDeliveryReminder.css';

/**
 * Aviso de entrega de caja (migración 62).
 * A la hora del corte (13 hs, la define la base), si un médico tiene plata para entregar y hoy no se
 * registró ninguna entrega, le pregunta a la secretaria si ya se la dio. "Sí, le entregué" registra la
 * entrega de todo lo cobrado hasta ese momento, en todos los medios (efectivo y pagos virtuales);
 * lo que se cobre después queda para la entrega siguiente. "Posponer 15 min" lo vuelve a preguntar
 * más tarde; se repite hasta que diga que sí.
 */
const CHECK_MS = 60 * 1000;
const SNOOZE_MS = 15 * 60 * 1000;
const SNOOZE_KEY = 'cash_reminder_snooze_until';

const CashDeliveryReminder = () => {
    const { user } = useAuth();
    const enabled = !!user && ['secretary', 'admin'].includes(user.role);
    const [data, setData] = useState(null);
    const [snoozeUntil, setSnoozeUntil] = useState(() => Number(localStorage.getItem(SNOOZE_KEY) || 0));
    const [now, setNow] = useState(() => Date.now());
    const [busyId, setBusyId] = useState(null);
    const [error, setError] = useState('');
    const fetching = useRef(false);

    const load = useCallback(async () => {
        if (fetching.current || document.visibilityState !== 'visible') return;
        fetching.current = true;
        try {
            setData(await financeService.getCashReminder());
        } catch {
            // Silencioso: es solo un recordatorio.
        } finally {
            fetching.current = false;
        }
    }, []);

    useEffect(() => {
        if (!enabled) return undefined;
        load();
        const timer = setInterval(() => { setNow(Date.now()); load(); }, CHECK_MS);
        const onVisible = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); load(); } };
        document.addEventListener('visibilitychange', onVisible);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
    }, [enabled, load]);

    if (!enabled || !data) return null;
    const due = (data.doctors || []).filter(d => d.due);
    if (due.length === 0 || now < snoozeUntil) return null;

    const snooze = () => {
        const until = Date.now() + SNOOZE_MS;
        localStorage.setItem(SNOOZE_KEY, String(until));
        setSnoozeUntil(until);
        setError('');
    };

    const delivered = async (doc) => {
        setBusyId(doc.doctor_id);
        setError('');
        try {
            await financeService.closeCashUntil({ doctorId: doc.doctor_id, until: data.today, channel: null });
            await load();
        } catch (err) {
            setError(getApiErrorMessage(err, 'No se pudo registrar la entrega. Probá de nuevo.'));
        } finally {
            setBusyId(null);
        }
    };

    return (
        <aside className="cash-reminder" role="alertdialog" aria-live="assertive" aria-label="Entrega de caja">
            <div className="cash-reminder__title">
                <Icon name="FINANCES" size="md" /> ¿Ya le entregaste la caja del día?
            </div>
            <p className="cash-reminder__muted">
                Es la hora del corte. Lo que se cobre después de entregar queda para la próxima entrega.
            </p>
            {due.map(doc => (
                <div className="cash-reminder__doctor" key={doc.doctor_id}>
                    <div className="cash-reminder__amounts">
                        <strong>{doc.doctor_name}</strong>
                        <span>Efectivo: {formatMoney(doc.cash_amount)}</span>
                        <span>Pagos virtuales: {formatMoney(doc.other_amount)}</span>
                        <span className="cash-reminder__total">Total: {formatMoney(doc.total)}</span>
                    </div>
                    <Button size="sm" variant="primary" onClick={() => delivered(doc)} disabled={busyId !== null}>
                        {busyId === doc.doctor_id ? 'Registrando…' : `Sí, le entregué ${formatMoney(doc.total)}`}
                    </Button>
                </div>
            ))}
            {error && <p className="cash-reminder__error" role="alert">{error}</p>}
            <div className="cash-reminder__actions">
                <Button size="sm" variant="secondary" onClick={snooze} disabled={busyId !== null}>
                    Todavía no, recordame en 15 minutos
                </Button>
            </div>
        </aside>
    );
};

export default CashDeliveryReminder;
