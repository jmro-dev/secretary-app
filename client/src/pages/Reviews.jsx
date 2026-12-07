import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import MainLayout from '../components/templates/MainLayout';
import Button from '../components/atoms/Button';
import Badge from '../components/atoms/Badge';
import Icon from '../components/atoms/Icon';
import Loading from '../components/atoms/Loading';
import api from '../api/axios';
import { useLanguage } from '../context/LanguageContext';
import { useMessage } from '../context/MessageContext';
import { useModal } from '../context/ModalContext';
import { useAppointments } from '../hooks/useAppointments';
import { formatDate } from '../utils/format';
import { getApiErrorMessage } from '../utils/apiError';
import './Reviews.css';

/**
 * Cola de pendientes de revisión (migración 42).
 * La base detecta turnos que no cumplen las reglas; acá la secretaría decide.
 * Nada se corrige solo: cada acción es una decisión de la persona.
 */
const FILTERS = [
    { value: '', label: 'Todos' },
    { value: 'payment_status', label: 'Estado de pago' },
    { value: 'past_appointment_open', label: 'Turnos pasados sin cerrar' }
];

const notifyChange = () => window.dispatchEvent(new Event('reviews-updated'));

const Reviews = () => {
    const { t } = useLanguage();
    const { showMessage } = useMessage();
    const { prompt, confirm } = useModal();
    const { updateStatus } = useAppointments();
    const navigate = useNavigate();
    const [kind, setKind] = useState('');
    const [items, setItems] = useState([]);
    const [available, setAvailable] = useState(true);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);

    const load = useCallback(async () => {
        try {
            const res = await api.get('/reviews', { params: kind ? { kind } : {} });
            setAvailable(res.data.available);
            setItems(res.data.items || []);
        } catch (err) {
            showMessage(getApiErrorMessage(err, 'No se pudo cargar la cola de revisión'), 'error');
        } finally {
            setLoading(false);
        }
    }, [kind, showMessage]);

    useEffect(() => { setLoading(true); load(); }, [load]);

    const afterChange = async () => { await load(); notifyChange(); };

    const resolve = async (item, resolution, note) => {
        setBusyId(item.id);
        try {
            await api.put(`/reviews/${item.id}/resolve`, { resolution, note });
            showMessage(resolution === 'accepted' ? 'Estado de pago actualizado' : 'Aviso resuelto', 'success');
            await afterChange();
        } catch (err) {
            showMessage(getApiErrorMessage(err, 'No se pudo resolver el aviso'), 'error');
        } finally {
            setBusyId(null);
        }
    };

    const handleAccept = async (item) => {
        const ok = await confirm(
            `El turno pasa de "${label(item.current_value)}" a "${label(item.suggested_value)}". ¿Confirmás?`,
            'Aplicar sugerencia'
        );
        if (ok) resolve(item, 'accepted');
    };

    const handleKeep = async (item) => {
        const note = await prompt('¿Por qué queda como está? (queda registrado)', '', 'Dejar como está');
        if (note === null) return;
        if (!note.trim()) {
            showMessage('Hace falta una nota para dejarlo como está', 'warning');
            return;
        }
        resolve(item, 'kept', note.trim());
    };

    // Turno pasado sin cerrar: se resuelve cambiando el estado del turno por el flujo normal.
    // Al cambiarlo, la base cierra el aviso sola.
    const handleStatus = async (item, status) => {
        setBusyId(item.id);
        try {
            const result = await updateStatus(item.appointment_id, status);
            if (result?.success) await afterChange();
        } finally {
            setBusyId(null);
        }
    };

    // Lleva a Turnos, en el día y el médico del turno, y abre su detalle.
    const openAppointment = (item) => navigate('/appointments', {
        state: {
            viewDoctorId: String(item.doctor_id),
            selectedDate: item.appointment_date,
            openApptId: item.appointment_id
        }
    });

    const label = (value) => {
        if (value === null || value === undefined || value === 'NULL') return 'Sin estado';
        return t(value) || value;
    };

    return (
        <MainLayout wide>
            <div className="reviews-page">
                <header className="dashboard-header animate-fadeIn">
                    <h1 className="dashboard-header__title">Para revisar</h1>
                    <p className="dashboard-header__subtitle">
                        Turnos de los últimos 90 días que no cumplen las reglas. Nada se corrige solo: decidí en cada caso.
                    </p>
                </header>

                <div className="reviews-filters animate-fadeIn">
                    {FILTERS.map(f => (
                        <Button
                            key={f.value || 'all'}
                            size="sm"
                            variant={kind === f.value ? 'primary' : 'ghost'}
                            onClick={() => setKind(f.value)}
                        >
                            {f.label}
                        </Button>
                    ))}
                </div>

                {loading ? (
                    <Loading variant="centered" text={t('loading') || 'Cargando...'} />
                ) : !available ? (
                    <div className="reviews-empty">
                        <Icon name="info" size="2rem" />
                        <p>La cola de revisión todavía no está activada en la base de datos.</p>
                    </div>
                ) : items.length === 0 ? (
                    <div className="reviews-empty">
                        <Icon name="task_alt" size="2rem" />
                        <p>No hay nada para revisar.</p>
                    </div>
                ) : (
                    <ul className="reviews-list animate-fadeIn">
                        {items.map(item => (
                            <li key={item.id} className="reviews-item">
                                <div className="reviews-item__main">
                                    <div className="reviews-item__title">
                                        <button type="button" className="reviews-item__link" onClick={() => openAppointment(item)}>
                                            {item.patient_name || 'Sin paciente'}
                                        </button>
                                        <span className="reviews-item__muted">
                                            {formatDate(item.appointment_date, true)} · {item.doctor_name}
                                        </span>
                                    </div>
                                    <div className="reviews-item__badges">
                                        <Badge variant={item.status}>{t(item.status) || item.status}</Badge>
                                        {item.kind === 'payment_status' ? (
                                            <span className="reviews-item__change">
                                                Pago: {label(item.current_value)}
                                                <Icon name="arrow_forward" size="1rem" />
                                                <strong>{label(item.suggested_value)}</strong>
                                            </span>
                                        ) : (
                                            <span className="reviews-item__change">
                                                El turno ya pasó y no se marcó qué pasó
                                            </span>
                                        )}
                                    </div>
                                    {item.kind === 'payment_status' && (item.paid_amount > 0 || item.pending_amount > 0) && (
                                        <div className="reviews-item__muted">
                                            Cobrado ${item.paid_amount.toLocaleString()} · Pendiente ${item.pending_amount.toLocaleString()}
                                        </div>
                                    )}
                                </div>

                                <div className="reviews-item__actions">
                                    <Button size="sm" variant="outline-info" onClick={() => openAppointment(item)}>
                                        <Icon name="open_in_new" size="1rem" /> Ver turno
                                    </Button>
                                    {item.kind === 'payment_status' ? (
                                        <Button size="sm" variant="success" disabled={busyId === item.id} onClick={() => handleAccept(item)}>
                                            Aplicar sugerencia
                                        </Button>
                                    ) : (
                                        <>
                                            <Button size="sm" variant="success" disabled={busyId === item.id} onClick={() => handleStatus(item, 'completed')}>
                                                {t('completed') || 'Atendido'}
                                            </Button>
                                            <Button size="sm" variant="warning" disabled={busyId === item.id} onClick={() => handleStatus(item, 'absent')}>
                                                {t('absent') || 'Ausente'}
                                            </Button>
                                            <Button size="sm" variant="outline-danger" disabled={busyId === item.id} onClick={() => handleStatus(item, 'cancelled')}>
                                                {t('cancelled') || 'Cancelado'}
                                            </Button>
                                        </>
                                    )}
                                    <Button size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => handleKeep(item)}>
                                        Dejar como está
                                    </Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </MainLayout>
    );
};

export default Reviews;
