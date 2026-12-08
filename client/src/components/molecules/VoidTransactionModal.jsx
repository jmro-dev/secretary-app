import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import Button from '../atoms/Button';
import Input from '../atoms/Input';
import { getApiErrorMessage } from '../../utils/apiError';
import { describe, splitDateTime, methodLabel } from '../../utils/financeLabels';
import { formatMoney } from '../../utils/format';
import './FinanceModals.css';

/**
 * Anular un movimiento cobrado (sp_void_transaction): no se borra, queda en la lista como
 * "Anulado" con el motivo y deja de contar en la caja y en las deudas.
 */
const VoidTransactionModal = ({ row, onClose, onConfirm }) => {
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (row) {
            setReason('');
            setError('');
            setSaving(false);
        }
    }, [row]);

    if (!row) return null;

    const when = splitDateTime(row.transaction_date);
    const handleConfirm = async () => {
        if (!reason.trim() || saving) return;
        setSaving(true);
        setError('');
        try {
            await onConfirm(reason.trim());
        } catch (err) {
            setError(getApiErrorMessage(err, 'No se pudo anular. Probá de nuevo.'));
            setSaving(false);
        }
    };

    return (
        <Modal
            isOpen={!!row}
            onClose={onClose}
            title="Anular movimiento"
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
                    <Button variant="danger" onClick={handleConfirm} disabled={!reason.trim() || saving}>
                        {saving ? 'Anulando…' : 'Anular'}
                    </Button>
                </>
            }
        >
            <div className="finance-modal">
                <dl className="finance-modal__summary">
                    <div><dt>Fecha</dt><dd>{when.date} {when.time}</dd></div>
                    <div><dt>Medio</dt><dd>{methodLabel(row)}</dd></div>
                    <div><dt>Monto</dt><dd>{formatMoney(row.amount)}</dd></div>
                </dl>
                <p className="finance-modal__note">{describe(row.description)}</p>
                <label className="finance-modal__field">
                    <span>Motivo (obligatorio)</span>
                    <Input value={reason} placeholder="Ej.: cargado dos veces" onChange={e => setReason(e.target.value)} />
                </label>
                <p className="finance-modal__note">
                    El movimiento queda en la lista como anulado, con el motivo, y deja de contar en la caja.
                    Si era el pago de un turno, el turno vuelve a figurar con lo que debe.
                </p>
                {error && <p className="finance-modal__error">{error}</p>}
            </div>
        </Modal>
    );
};

export default VoidTransactionModal;
