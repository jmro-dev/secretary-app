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
import { formatDate } from '../utils/format';
import { getApiErrorMessage } from '../utils/apiError';
import { appointmentLinkState } from '../utils/reviewLinks';
import './Reviews.css';

/**
 * Cola de pendientes de revisión (migración 42).
 * La base detecta turnos que no cumplen las reglas. Desde acá solo se abre el turno ("Ver turno"):
 * se corrige en su ventana de siempre (cobrar, bonificar, marcar atendido/ausente, cancelar...),
 * que ya tiene la lógica de negocio. Al corregirlo, la base cierra el aviso sola.
 */
const FILTERS = [
    { value: '', label: 'Todos' },
    { value: 'debt', label: 'Deudores' },
    { value: 'institution_debt', label: 'Deudas de instituciones' },
    { value: 'payment_status', label: 'Estado de pago' },
    { value: 'past_appointment_open', label: 'Turnos pasados sin cerrar' }
];

const notifyChange = () => window.dispatchEvent(new Event('reviews-updated'));

const Reviews = () => {
    const { t } = useLanguage();
    const { showMessage } = useMessage();
    const navigate = useNavigate();
    const [kind, setKind] = useState('');
    const [items, setItems] = useState([]);
    const [available, setAvailable] = useState(true);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        try {
            const res = await api.get('/reviews', { params: kind ? { kind } : {} });
            setAvailable(res.data.available);
            setItems(res.data.items || []);
            notifyChange(); // el contador del menú se actualiza con lo que se corrigió
        } catch (err) {
            showMessage(getApiErrorMessage(err, 'No se pudo cargar la cola de revisión'), 'error');
        } finally {
            setLoading(false);
        }
    }, [kind, showMessage]);

    useEffect(() => { setLoading(true); load(); }, [load]);

    // Lleva a Turnos, en el día y el médico del turno, y abre su detalle.
    const openAppointment = (item) => navigate('/appointments', { state: appointmentLinkState(item) });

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
                        Turnos de los últimos 90 días que no cumplen las reglas. Abrí cada turno con "Ver turno" y corregilo ahí: el aviso se cierra solo.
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
                                        {item.kind === 'debt' ? (
                                            <span className="reviews-item__change reviews-item__change--debt">
                                                Debe <strong>${item.pending_amount.toLocaleString()}</strong>
                                                {item.paid_amount > 0 && <span className="reviews-item__muted"> (pagó ${item.paid_amount.toLocaleString()})</span>}
                                            </span>
                                        ) : item.kind === 'institution_debt' ? (
                                            <span className="reviews-item__change reviews-item__change--debt">
                                                {item.institution_name || 'La institución'} debe <strong>${item.institution_pending_amount.toLocaleString()}</strong>
                                                {item.institution_paid_amount > 0 && <span className="reviews-item__muted"> (pagó ${item.institution_paid_amount.toLocaleString()})</span>}
                                            </span>
                                        ) : item.kind === 'payment_status' ? (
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
                                    {item.kind === 'institution_debt' && item.institution_id && (
                                        <Button size="sm" variant="secondary"
                                            onClick={() => navigate('/institutions', { state: { institutionId: item.institution_id } })}>
                                            <Icon name="account_balance" size="1rem" /> Cobrar a la institución
                                        </Button>
                                    )}
                                    <Button size="sm" variant="primary" onClick={() => openAppointment(item)}>
                                        <Icon name="open_in_new" size="1rem" /> Ver turno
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
