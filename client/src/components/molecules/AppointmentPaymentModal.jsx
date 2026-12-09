import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import Button from '../atoms/Button';
import CurrencyInput from '../atoms/CurrencyInput';
import Select from '../atoms/Select';
import { getPaymentMethods } from '../../constants/transactionOptions';
import { financeService } from '../../services/financeService';
import { getApiErrorMessage } from '../../utils/apiError';
import { formatMoney } from '../../utils/format';
import './AppointmentPaymentModal.css';
import Icon from '../atoms/Icon';


const REQUEST_TYPES = { prescription: 'Receta', license: 'Licencia', certificate: 'Certificado' };

/**
 * Cobro de lo que debe el PACIENTE por un turno (migración 45) o, con kind="request", por un pedido
 * (receta, licencia, certificado; migración 59).
 * Muestra cuánto debe y cuánto pagó; la parte de la institución se informa aparte y se cobra
 * desde Instituciones. Un pago puede tener varios medios; la base imputa cada uno y rechaza
 * si el total supera lo que debe.
 */
const AppointmentPaymentModal = ({ isOpen, onClose, balance, onPaid, t, kind = 'appointment' }) => {
    const isRequest = kind === 'request';
    const paymentMethods = getPaymentMethods(t);
    const pending = Number(balance?.pending_amount || 0);
    const [lines, setLines] = useState([{ amount: pending, method: 'cash' }]);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setLines([{ amount: pending, method: 'cash' }]);
            setError('');
            setSaving(false);
        }
    }, [isOpen, balance?.id, pending]);

    if (!balance) return null;

    const total = lines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
    const remaining = Math.round((pending - total) * 100) / 100;
    const updateLine = (i, field, value) =>
        setLines(prev => prev.map((l, idx) => (idx === i ? { ...l, [field]: value } : l)));
    const addLine = () => setLines(prev => [...prev, { amount: remaining > 0 ? remaining : '', method: 'transfer' }]);
    const removeLine = (i) => setLines(prev => prev.filter((_, idx) => idx !== i));

    const validationError =
        lines.some(l => !(Number(l.amount) > 0)) ? 'Cada pago tiene que tener un monto mayor a cero.'
            : total > pending ? `El total (${formatMoney(total)}) supera lo que debe el paciente (${formatMoney(pending)}).`
                : '';

    const handleConfirm = async () => {
        if (validationError || saving) return;
        setSaving(true);
        setError('');
        try {
            const pay = isRequest ? financeService.payRequest : financeService.payAppointment;
            const after = await pay(balance.id, lines.map(l => ({
                amount: Number(l.amount), method: l.method
            })));
            onPaid && onPaid(after);
        } catch (err) {
            setError(getApiErrorMessage(err, 'No se pudo registrar el pago. Probá de nuevo.'));
            setSaving(false);
        }
    };

    const hasInstitution = !isRequest && !!balance.institution_id &&
        (Number(balance.institution_pending_amount) > 0 || Number(balance.institution_paid_amount) > 0);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isRequest ? 'Cobrar pedido' : 'Cobrar turno'}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={saving}>{t('cancel') || 'Cancelar'}</Button>
                    <Button onClick={handleConfirm} disabled={!!validationError || saving}>
                        {saving ? 'Registrando…' : `Cobrar ${formatMoney(total)}`}
                    </Button>
                </>
            }
        >
            <div className="appointment-payment-modal">
                <div className="appointment-payment-modal__header">
                    <strong>{balance.patient_name || 'Paciente'}</strong>
                    <span className="appointment-payment-modal__muted">
                        {isRequest ? `${REQUEST_TYPES[balance.type] || 'Pedido'} · ` : ''}
                        {(() => {
                            const date = isRequest ? balance.created_at : balance.appointment_date;
                            return date ? new Date(date).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '';
                        })()}
                        {balance.doctor_name ? ` · ${balance.doctor_name}` : ''}
                    </span>
                </div>

                <dl className="appointment-payment-modal__summary">
                    <div><dt>Debe</dt><dd className="appointment-payment-modal__due">{formatMoney(pending)}</dd></div>
                    <div><dt>Ya pagó</dt><dd>{formatMoney(balance.paid_amount)}</dd></div>
                </dl>

                {hasInstitution && (
                    <p className="appointment-payment-modal__note">
                        Parte de {balance.institution_name || 'la institución'}: {formatMoney(balance.institution_pending_amount)} pendiente
                        {Number(balance.institution_paid_amount) > 0 ? `, ${formatMoney(balance.institution_paid_amount)} pagado` : ''}.
                        Se cobra desde Instituciones; no se incluye acá.
                    </p>
                )}

                {lines.map((line, i) => (
                    <div className="appointment-payment-modal__line" key={i}>
                        <div className="appointment-payment-modal__field">
                            <label className="appointment-payment-modal__label">{t('amount') || 'Monto'} ($)</label>
                            <CurrencyInput value={line.amount} onChange={(e) => updateLine(i, 'amount', e.target.value)} />
                        </div>
                        <div className="appointment-payment-modal__field">
                            <label className="appointment-payment-modal__label">{t('payment_method') || 'Medio de pago'}</label>
                            <Select value={line.method} onChange={(e) => updateLine(i, 'method', e.target.value)} options={paymentMethods} />
                        </div>
                        {lines.length > 1 && (
                            <Button variant="secondary" size="sm" onClick={() => removeLine(i)} aria-label="Quitar este pago" icon={<Icon name="CLOSE" size="sm" />} />
                        )}
                    </div>
                ))}

                <div className="appointment-payment-modal__actions">
                    <Button variant="secondary" size="sm" onClick={addLine} disabled={remaining <= 0}>+ Otro medio de pago</Button>
                    {total > 0 && total < pending && !validationError && (
                        <span className="appointment-payment-modal__muted">Pago parcial: quedan {formatMoney(remaining)} pendientes.</span>
                    )}
                </div>

                {(validationError || error) && (
                    <p className="appointment-payment-modal__error" role="alert">{error || validationError}</p>
                )}
            </div>
        </Modal>
    );
};

export default AppointmentPaymentModal;
