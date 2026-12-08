import React, { useCallback, useState } from 'react';
import AppointmentPaymentModal from '../components/molecules/AppointmentPaymentModal';
import { financeService } from '../services/financeService';
import { getApiErrorMessage } from '../utils/apiError';
import { useModal } from '../context/ModalContext';
import { formatMoney } from '../utils/format';

/**
 * "Pagar" desde un turno (migración 45).
 * - Si el paciente debe algo del turno: modal de cobro de esa deuda (no propone el precio de lista
 *   ni toca la parte de la institución).
 * - Si ya pagó todo: avisa cuánto pagó y pregunta antes de registrar otro cobro.
 * - Si el turno no tiene cobros: sigue con el modal de cobro de siempre (fallback).
 * Devuelve { openPayment, paymentModal }: paymentModal se renderiza en la página.
 */
export const useAppointmentPayment = ({ fallback, onPaid, t }) => {
    const { alert, confirm } = useModal();
    const [state, setState] = useState({ open: false, balance: null });

    const openPayment = useCallback(async (appt) => {
        if (!appt?.id) return fallback(appt);
        let balance;
        try {
            balance = await financeService.getAppointmentBalance(appt.id);
        } catch (err) {
            await alert(getApiErrorMessage(err, 'No se pudo consultar el saldo del turno. Probá de nuevo.'));
            return;
        }
        if (balance.pending_amount > 0) {
            setState({ open: true, balance });
            return;
        }
        if (balance.paid_amount > 0 || balance.bonified) {
            const paid = formatMoney(balance.paid_amount);
            const msg = balance.bonified
                ? 'Este turno está bonificado. ¿Registrar un cobro nuevo igual?'
                : `El paciente no debe nada de este turno (ya pagó ${paid}). ¿Registrar un cobro nuevo igual?`;
            if (!(await confirm(msg))) return;
        }
        fallback(appt);
    }, [fallback, alert, confirm]);

    const close = useCallback(() => setState(prev => ({ ...prev, open: false })), []);

    const handlePaid = useCallback((after) => {
        setState(prev => ({ ...prev, open: false }));
        window.dispatchEvent(new Event('reviews-updated'));
        onPaid && onPaid(after);
    }, [onPaid]);

    const paymentModal = (
        <AppointmentPaymentModal
            isOpen={state.open}
            onClose={close}
            balance={state.balance}
            onPaid={handlePaid}
            t={t}
        />
    );

    return { openPayment, paymentModal };
};
