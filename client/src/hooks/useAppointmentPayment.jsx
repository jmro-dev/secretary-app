import React, { useCallback, useState } from 'react';
import AppointmentPaymentModal from '../components/molecules/AppointmentPaymentModal';
import { financeService } from '../services/financeService';
import { getApiErrorMessage } from '../utils/apiError';
import { useModal } from '../context/ModalContext';
import { formatMoney } from '../utils/format';

const hasCharges = (b) =>
    b.paid_amount > 0 || b.pending_amount > 0 || b.institution_paid_amount > 0 || b.institution_pending_amount > 0;

/**
 * "Pagar" desde un turno. Todo cobro de un turno pasa por la base (migraciones 45 y 53), que no deja
 * cobrar más de lo que se debe ni dos veces:
 * - Si el paciente debe algo del turno: modal de cobro de esa deuda.
 * - Si ya pagó todo o está bonificado: lo avisa y no registra nada.
 * - Si el turno no tiene ningún cobro generado (turnos viejos): ofrece generarlo con el precio del
 *   médico (la base lo calcula, con la cobertura si el turno tiene institución) y sigue con el cobro.
 * Devuelve { openPayment, paymentModal }: paymentModal se renderiza en la página.
 */
export const useAppointmentPayment = ({ onPaid, t }) => {
    const { alert, confirm } = useModal();
    const [state, setState] = useState({ open: false, balance: null });

    const openPayment = useCallback(async (appt) => {
        if (!appt?.id) return;
        let balance;
        try {
            balance = await financeService.getAppointmentBalance(appt.id);
            if (balance.pending_amount <= 0 && !balance.bonified && !hasCharges(balance)) {
                const ok = await confirm('Este turno no tiene el cobro generado. ¿Generarlo con el precio del médico y cobrar?');
                if (!ok) return;
                balance = await financeService.generateAppointmentDebt(appt.id);
            }
        } catch (err) {
            await alert(getApiErrorMessage(err, 'No se pudo consultar el saldo del turno. Probá de nuevo.'));
            return;
        }
        if (balance.pending_amount > 0) {
            setState({ open: true, balance });
            return;
        }
        if (balance.bonified) {
            await alert('Este turno está bonificado: el paciente no tiene nada que pagar.');
        } else if (balance.paid_amount > 0) {
            await alert(`El paciente no debe nada de este turno (ya pagó ${formatMoney(balance.paid_amount)}).`);
        } else {
            await alert('El paciente no tiene nada que pagar de este turno (lo cubre la institución o el turno no tiene precio).');
        }
        onPaid && onPaid(balance);
    }, [alert, confirm, onPaid]);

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
