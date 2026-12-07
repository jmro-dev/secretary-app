import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import { formatDate } from '../../utils/format';
import { appointmentLinkState } from '../../utils/reviewLinks';
import './ReviewNudge.css';

/**
 * Aviso no invasivo de la cola "Para revisar".
 * Si la secretaría no usa la app por un rato (sin mouse ni teclado, con la pestaña visible),
 * muestra UN turno pendiente de revisar en una tarjeta chica abajo a la derecha.
 * No bloquea nada; queda visible hasta que la persona lo mira, lo pospone o lo cierra.
 * Va rotando los turnos para no mostrar siempre el mismo.
 */
const IDLE_MS = 3 * 60 * 1000;      // inactividad antes de mostrar
const SNOOZE_MS = 20 * 60 * 1000;   // "Más tarde"
const CHECK_MS = 30 * 1000;
const SNOOZE_KEY = 'review_nudge_snooze_until';
const SEEN_KEY = 'review_nudge_seen_ids';
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'];

let lastActivity = Date.now();
const markActivity = () => { lastActivity = Date.now(); };

const readSeen = () => {
    try { return JSON.parse(sessionStorage.getItem(SEEN_KEY)) || []; } catch { return []; }
};

const describe = (item, t) => {
    if (item.kind === 'past_appointment_open') return 'El turno ya pasó y no se marcó qué pasó';
    if (item.kind === 'debt') return 'Debe $' + Number(item.pending_amount || 0).toLocaleString() + ': registrá el pago desde el turno';
    const label = (v) => (!v || v === 'NULL') ? 'sin estado' : (t(v) || v);
    return `Estado de pago: ${label(item.current_value)} → ${label(item.suggested_value)}`;
};

const ReviewNudge = () => {
    const { user } = useAuth();
    const { t } = useLanguage();
    const navigate = useNavigate();
    const location = useLocation();
    const [item, setItem] = useState(null);
    const fetching = useRef(false);

    const enabled = !!user && ['secretary', 'admin'].includes(user.role);
    const onReviewsPage = location.pathname === '/reviews';

    useEffect(() => {
        if (!enabled) return;
        ACTIVITY_EVENTS.forEach(e => window.addEventListener(e, markActivity, { passive: true }));
        return () => ACTIVITY_EVENTS.forEach(e => window.removeEventListener(e, markActivity));
    }, [enabled]);

    const pickItem = useCallback(async () => {
        if (fetching.current) return;
        fetching.current = true;
        try {
            const res = await api.get('/reviews');
            const items = res.data?.available ? res.data.items || [] : [];
            if (items.length === 0) return;
            let seen = readSeen().filter(id => items.some(i => i.id === id));
            let candidates = items.filter(i => !seen.includes(i.id));
            if (candidates.length === 0) { seen = []; candidates = items; }
            const next = candidates[0];
            sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen, next.id]));
            setItem(next);
        } catch {
            // Silencioso: es solo un recordatorio.
        } finally {
            fetching.current = false;
        }
    }, []);

    useEffect(() => {
        if (!enabled || onReviewsPage || item) return;
        const timer = setInterval(() => {
            const snoozeUntil = Number(sessionStorage.getItem(SNOOZE_KEY) || 0);
            if (document.visibilityState !== 'visible') return;
            if (Date.now() < snoozeUntil) return;
            if (Date.now() - lastActivity < IDLE_MS) return;
            pickItem();
        }, CHECK_MS);
        return () => clearInterval(timer);
    }, [enabled, onReviewsPage, item, pickItem]);

    if (!enabled || onReviewsPage || !item) return null;

    const close = (snooze) => {
        if (snooze) sessionStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
        markActivity();
        setItem(null);
    };

    return (
        <aside className="review-nudge" role="status" aria-live="polite">
            <div className="review-nudge__header">
                <span className="review-nudge__title">
                    <Icon name="fact_check" size="1.1rem" /> ¿Un momento? Hay un turno para revisar
                </span>
                <button type="button" className="review-nudge__close" aria-label="Cerrar" onClick={() => close(false)}>
                    <Icon name="close" size="1rem" />
                </button>
            </div>
            <div className="review-nudge__body">
                <strong>{item.patient_name || 'Sin paciente'}</strong>
                <span className="review-nudge__muted">{formatDate(item.appointment_date, true)} · {item.doctor_name}</span>
                <span>{describe(item, t)}</span>
            </div>
            <div className="review-nudge__actions">
                <Button size="sm" variant="primary" onClick={() => { close(false); navigate('/appointments', { state: appointmentLinkState(item) }); }}>
                    Ver turno
                </Button>
                <Button size="sm" variant="ghost" onClick={() => close(true)}>Más tarde</Button>
                <Button size="sm" variant="link" onClick={() => { close(false); navigate('/reviews'); }}>Ir a la lista</Button>
            </div>
        </aside>
    );
};

export default ReviewNudge;
