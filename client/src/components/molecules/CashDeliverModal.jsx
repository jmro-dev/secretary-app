import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import Button from '../atoms/Button';
import CurrencyInput from '../atoms/CurrencyInput';
import Input from '../atoms/Input';
import { getApiErrorMessage } from '../../utils/apiError';
import { CHANNEL_LABELS } from '../../utils/financeLabels';
import { formatMoney } from '../../utils/format';
import './FinanceModals.css';

/**
 * Entrega de un monto elegido de la caja de un médico y medio (sp_deliver_cash).
 * La base rechaza si supera lo que hay en la caja.
 */
const CashDeliverModal = ({ target, onClose, onConfirm }) => {
    const [amount, setAmount] = useState('');
    const [description, setDescription] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (target) {
            setAmount(target.balance);
            setDescription(`Entrega de caja a ${target.doctor_name}`);
            setError('');
            setSaving(false);
        }
    }, [target]);

    if (!target) return null;

    const value = Number(amount) || 0;
    const validation = value <= 0 ? 'El monto tiene que ser mayor a cero.'
        : value > target.balance + 0.01 ? `El monto supera lo que hay en la caja (${formatMoney(target.balance)}).` : '';

    const handleConfirm = async () => {
        if (validation || saving) return;
        setSaving(true);
        setError('');
        try {
            await onConfirm({ amount: value, description });
        } catch (err) {
            setError(getApiErrorMessage(err, 'No se pudo registrar la entrega. Probá de nuevo.'));
            setSaving(false);
        }
    };

    return (
        <Modal
            isOpen={!!target}
            onClose={onClose}
            title="Entregar monto"
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
                    <Button variant="primary" onClick={handleConfirm} disabled={!!validation || saving}>
                        {saving ? 'Registrando…' : `Entregar ${formatMoney(value)}`}
                    </Button>
                </>
            }
        >
            <div className="finance-modal">
                <dl className="finance-modal__summary">
                    <div><dt>Médico</dt><dd>{target.doctor_name}</dd></div>
                    <div><dt>Medio</dt><dd>{CHANNEL_LABELS[target.channel] || target.channel}</dd></div>
                    <div><dt>En caja</dt><dd>{formatMoney(target.balance)}</dd></div>
                </dl>
                <label className="finance-modal__field">
                    <span>Monto a entregar</span>
                    <CurrencyInput value={amount} onChange={e => setAmount(e.target.value)} />
                </label>
                <label className="finance-modal__field">
                    <span>Descripción</span>
                    <Input value={description} onChange={e => setDescription(e.target.value)} />
                </label>
                <p className="finance-modal__note">
                    Para entregar todo lo pendiente usá "Cerrar hasta hoy": deja cada día cubierto.
                </p>
                {(validation || error) && <p className="finance-modal__error">{error || validation}</p>}
            </div>
        </Modal>
    );
};

export default CashDeliverModal;
