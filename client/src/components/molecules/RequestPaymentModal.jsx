import React, { useEffect, useState } from 'react';
import AppointmentPaymentModal from './AppointmentPaymentModal';
import { financeService } from '../../services/financeService';
import { getApiErrorMessage } from '../../utils/apiError';
import { useModal } from '../../context/ModalContext';
import { formatMoney } from '../../utils/format';

/**
 * "Cobrar" desde un pedido (receta, licencia, certificado). Todo pasa por la base (migración 59),
 * que no deja cobrar más de lo que se debe ni dos veces:
 * - Si el paciente debe algo del pedido: modal de cobro de esa deuda.
 * - Si ya pagó o está bonificado: lo avisa y no registra nada.
 * - Si el pedido no tiene cobro generado (todavía no se hizo, o es viejo): ofrece generarlo con el
 *   precio del médico y sigue con el cobro (cobro por adelantado).
 */
const RequestPaymentModal = ({ isOpen, requestId, onClose, onPaid, t }) => {
    const { alert, confirm } = useModal();
    const [balance, setBalance] = useState(null);

    useEffect(() => {
        if (!isOpen || !requestId) {
            setBalance(null);
            return undefined;
        }
        let stale = false;
        (async () => {
            let b;
            try {
                b = await financeService.getRequestBalance(requestId);
                if (b.pending_amount <= 0 && !b.bonified && b.charges === 0) {
                    const ok = await confirm('Este pedido no tiene el cobro generado. ¿Generarlo con el precio del médico y cobrar?');
                    if (!ok) { if (!stale) onClose(); return; }
                    b = await financeService.generateRequestDebt(requestId);
                }
            } catch (err) {
                await alert(getApiErrorMessage(err, 'No se pudo consultar el saldo del pedido. Probá de nuevo.'));
                if (!stale) onClose();
                return;
            }
            if (stale) return;
            if (b.pending_amount > 0) {
                setBalance(b);
                return;
            }
            if (b.bonified) await alert('Este pedido está bonificado: el paciente no tiene nada que pagar.');
            else if (b.paid_amount > 0) await alert(`El paciente no debe nada de este pedido (ya pagó ${formatMoney(b.paid_amount)}).`);
            else await alert('El paciente no tiene nada que pagar de este pedido (el médico no tiene precio cargado para este tipo de pedido o lo cubre la obra social).');
            onClose();
            onPaid && onPaid(b);
        })();
        return () => { stale = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, requestId]);

    return (
        <AppointmentPaymentModal
            kind="request"
            isOpen={isOpen && !!balance}
            onClose={onClose}
            balance={balance}
            onPaid={(after) => {
                onClose();
                window.dispatchEvent(new Event('reviews-updated'));
                onPaid && onPaid(after);
            }}
            t={t}
        />
    );
};

export default RequestPaymentModal;
