import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useModal } from '../context/ModalContext';
import { useMessage } from '../context/MessageContext';
import { useConfig } from '../context/ConfigContext';
import { financeService } from '../services/financeService';
import { getApiErrorMessage } from '../utils/apiError';
import { CHANNEL_LABELS, formatDay } from '../utils/financeLabels';
import { formatMoney } from '../utils/format';

/**
 * Pantalla de Finanzas. Todo lo que es plata (caja, días sin cerrar, resumen, deuda, totales de la
 * lista) lo calcula la base (migraciones 46 y 47); acá solo se piden los datos y se muestran.
 */

const localToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const monthStart = () => `${localToday().slice(0, 8)}01`;

const DEFAULT_FILTERS = () => ({ from: monthStart(), to: localToday(), channel: 'all', status: 'all', kind: 'all', q: '' });
const PAGE_SIZE = 50;

export const useFinancesPageController = () => {
    const { user } = useAuth();
    const { t } = useLanguage();
    const { showMessage } = useMessage();
    const { alert, confirm } = useModal();
    const { settings } = useConfig();

    const canSee = user.role === 'admin' || user.role === 'secretary';
    const canManage = user.role === 'admin' || settings?.enable_secretary_finance_crud === 'true';

    const [doctors, setDoctors] = useState([]);
    const [doctorId, setDoctorId] = useState(localStorage.getItem('last_selected_doctor_id') || '');

    const [cash, setCash] = useState({ boxes: [], pending_days: [], today: localToday() });
    const [summary, setSummary] = useState(null);
    const [cashLoading, setCashLoading] = useState(true);
    const [cashError, setCashError] = useState('');

    const [filters, setFilters] = useState(DEFAULT_FILTERS);
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [ledger, setLedger] = useState({ rows: [], total: 0, totals: { income: 0, expense: 0, delivered: 0 }, page: 1, page_size: PAGE_SIZE });
    const [ledgerLoading, setLedgerLoading] = useState(true);
    const [ledgerError, setLedgerError] = useState('');

    const [newTxOpen, setNewTxOpen] = useState(false);
    const [editingTx, setEditingTx] = useState(null);
    const [deliverTarget, setDeliverTarget] = useState(null); // { doctor_id, doctor_name, channel, balance }
    const [voidTarget, setVoidTarget] = useState(null);       // fila de la lista
    const [busy, setBusy] = useState(false);

    // --- carga
    const loadCash = useCallback(async () => {
        if (!canSee) return;
        setCashLoading(true);
        setCashError('');
        try {
            const [box, sum] = await Promise.all([financeService.getCashBox(doctorId), financeService.getSummary(doctorId)]);
            setCash(box);
            setSummary(sum);
        } catch (err) {
            setCashError(getApiErrorMessage(err, 'No se pudo leer la caja. Probá de nuevo.'));
        } finally {
            setCashLoading(false);
        }
    }, [canSee, doctorId]);

    const requestId = useRef(0);
    const loadLedger = useCallback(async () => {
        if (!canSee) return;
        const myRequest = ++requestId.current;
        setLedgerLoading(true);
        setLedgerError('');
        try {
            const params = { doctor_id: doctorId || undefined, page, page_size: PAGE_SIZE };
            Object.entries(filters).forEach(([k, v]) => { if (v && v !== 'all') params[k] = v; });
            const data = await financeService.getLedger(params);
            if (myRequest === requestId.current) setLedger(data);
        } catch (err) {
            if (myRequest === requestId.current) setLedgerError(getApiErrorMessage(err, 'No se pudieron leer los movimientos.'));
        } finally {
            if (myRequest === requestId.current) setLedgerLoading(false);
        }
    }, [canSee, doctorId, filters, page]);

    const reloadAll = useCallback(() => { loadCash(); loadLedger(); }, [loadCash, loadLedger]);

    useEffect(() => {
        if (!canSee) return;
        api.get('/users/doctors').then(res => setDoctors(res.data || [])).catch(() => setDoctors([]));
    }, [canSee]);

    useEffect(() => {
        localStorage.setItem('last_selected_doctor_id', doctorId);
        loadCash();
    }, [doctorId, loadCash]);

    useEffect(() => { loadLedger(); }, [loadLedger]);

    // La búsqueda por texto se aplica cuando se deja de escribir.
    useEffect(() => {
        const id = setTimeout(() => {
            setFilters(prev => {
                if (prev.q === search.trim()) return prev;
                setPage(1);
                return { ...prev, q: search.trim() };
            });
        }, 400);
        return () => clearTimeout(id);
    }, [search]);

    // --- acciones
    const setFilter = (key, value) => { setFilters(prev => ({ ...prev, [key]: value })); setPage(1); };
    const resetFilters = () => { setFilters(DEFAULT_FILTERS()); setSearch(''); setPage(1); };
    const selectDoctor = (id) => { setDoctorId(id); setPage(1); };

    // Cerrar = entregar todo lo pendiente hasta un día (incluido). channel null = todos los medios.
    const closeUntil = async ({ doctorId: docId, doctorName, until, channel, amount }) => {
        const what = channel ? CHANNEL_LABELS[channel] : 'todos los medios';
        const dayText = until === cash.today ? 'hoy' : `el ${formatDay(until)}`;
        const ok = await confirm(
            `Se va a registrar como entregado ${formatMoney(amount)} de ${doctorName || 'todos los médicos'} (${what}): ` +
            `todo lo pendiente hasta ${dayText} inclusive.`,
            'Cerrar caja'
        );
        if (!ok) return;
        setBusy(true);
        try {
            const res = await financeService.closeCashUntil({ doctorId: docId, until, channel });
            showMessage(`Caja cerrada: ${formatMoney(res.total)} entregado.`, 'success');
            reloadAll();
        } catch (err) {
            alert(getApiErrorMessage(err, 'No se pudo cerrar la caja. Probá de nuevo.'));
        } finally {
            setBusy(false);
        }
    };

    // Los modales muestran el error si la llamada falla (lo lanzan de nuevo).
    const deliver = async ({ amount, description }) => {
        if (!deliverTarget) return;
        await financeService.deliverCash({
            doctorId: deliverTarget.doctor_id, channel: deliverTarget.channel, amount, description
        });
        showMessage(`Entrega registrada: ${formatMoney(amount)}.`, 'success');
        setDeliverTarget(null);
        reloadAll();
    };

    const voidTx = async (reason) => {
        if (!voidTarget) return;
        await financeService.voidTransaction(voidTarget.id, reason);
        showMessage('Movimiento anulado.', 'success');
        setVoidTarget(null);
        reloadAll();
    };

    // Borrar solo se ofrece para lo que no está cobrado (lo cobrado se anula).
    const deleteTx = async (row) => {
        if (!await confirm(`¿Borrar "${row.description || 'este movimiento'}" (${formatMoney(row.amount)})?`, 'Borrar')) return;
        try {
            await api.delete(`/finances/transactions/${row.id}`);
            showMessage('Movimiento borrado.', 'success');
            reloadAll();
        } catch (err) {
            alert(getApiErrorMessage(err, 'No se pudo borrar el movimiento.'));
        }
    };

    const saveEdit = async () => {
        if (!editingTx) return;
        try {
            await api.put(`/finances/transactions/${editingTx.id}`, editingTx);
            showMessage('Movimiento actualizado.', 'success');
            setEditingTx(null);
            reloadAll();
        } catch (err) {
            alert(getApiErrorMessage(err, 'No se pudo guardar el cambio.'));
        }
    };

    const generateInvoice = async (row) => {
        if (!await confirm('¿Generar la factura electrónica de este cobro?', 'Facturar')) return;
        try {
            const res = await api.post('/billing/invoice', { transactionId: row.id, cbteTipo: 11 });
            showMessage(`Factura ${res.data?.invoice?.number || ''} generada.`, 'success');
            loadLedger();
        } catch (err) {
            showMessage(err.response?.data?.error || 'No se pudo generar la factura.', 'error');
        }
    };

    const syncGoogle = async (row) => {
        try {
            await api.post(`/google/sync-transaction/${row.id}`);
            showMessage('Sincronizado con Google.', 'success');
        } catch (err) {
            showMessage('No se pudo sincronizar con Google.', 'error');
        }
    };

    return {
        user, t, settings, canSee, canManage, busy,
        doctors, doctorId, selectDoctor,
        cash, summary, cashLoading, cashError,
        ledger, ledgerLoading, ledgerError, filters, search, page, pageSize: PAGE_SIZE,
        newTxOpen, editingTx, deliverTarget, voidTarget,
        actions: {
            setFilter, resetFilters, setSearch, setPage, reloadAll,
            openNewTx: () => setNewTxOpen(true),
            closeNewTx: () => setNewTxOpen(false),
            setEditingTx, saveEdit,
            openDeliver: setDeliverTarget, closeDeliver: () => setDeliverTarget(null), deliver,
            openVoid: setVoidTarget, closeVoid: () => setVoidTarget(null), voidTx,
            closeUntil, deleteTx, generateInvoice, syncGoogle
        }
    };
};
