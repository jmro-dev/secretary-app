import React from 'react';
import Badge from '../atoms/Badge';
import { getStatusBadge } from '../../constants/statusBadges';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import Input from '../atoms/Input';
import Select from '../atoms/Select';
import { CHANNEL_OPTIONS, KIND_LABELS, methodLabel, statusLabel, statusTone, describe, splitDateTime } from '../../utils/financeLabels';
import { formatMoney } from '../../utils/format';
import './FinanceLedger.css';

/**
 * Lista de movimientos con filtros y páginas resueltos en el servidor (GET /finances/ledger).
 * Lo cobrado no se borra: se anula (queda en la lista con el motivo). Borrar queda para lo pendiente.
 */
const STATUS_OPTIONS = [
    { value: 'all', label: 'Todos (menos lo a futuro)' },
    { value: 'paid', label: 'Cobrado / entregado' },
    { value: 'pending', label: 'Pendiente' },
    { value: 'future', label: 'A futuro (turnos y pedidos que no llegaron)' },
    { value: 'void', label: 'Anulado' }
];

const KIND_OPTIONS = [
    { value: 'all', label: 'Todo' },
    { value: 'income', label: 'Ingresos' },
    { value: 'expense', label: 'Gastos' },
    { value: 'delivery', label: 'Entregas' }
];

const FinanceLedger = ({
    ledger, loading, error, filters, search, page, pageSize, canManage, actions
}) => {
    const totalPages = Math.max(Math.ceil(ledger.total / pageSize), 1);
    const colSpan = canManage ? 6 : 5;

    return (
        <section className="finance-ledger">
            <header className="finance-ledger__header">
                <h3 className="finance-ledger__title">Movimientos</h3>
                <div className="finance-ledger__filters">
                    <label className="finance-ledger__field">
                        <span>Desde</span>
                        <Input type="date" size="sm" value={filters.from} onChange={e => actions.setFilter('from', e.target.value)} />
                    </label>
                    <label className="finance-ledger__field">
                        <span>Hasta</span>
                        <Input type="date" size="sm" value={filters.to} onChange={e => actions.setFilter('to', e.target.value)} />
                    </label>
                    <label className="finance-ledger__field">
                        <span>Tipo</span>
                        <Select size="sm" value={filters.kind} options={KIND_OPTIONS} onChange={e => actions.setFilter('kind', e.target.value)} />
                    </label>
                    <label className="finance-ledger__field">
                        <span>Medio</span>
                        <Select size="sm" value={filters.channel}
                            options={[{ value: 'all', label: 'Todos los medios' }, ...CHANNEL_OPTIONS]}
                            onChange={e => actions.setFilter('channel', e.target.value)} />
                    </label>
                    <label className="finance-ledger__field">
                        <span>Estado</span>
                        <Select size="sm" value={filters.status} options={STATUS_OPTIONS} onChange={e => actions.setFilter('status', e.target.value)} />
                    </label>
                    <label className="finance-ledger__field finance-ledger__field--grow">
                        <span>Buscar</span>
                        <Input size="sm" value={search} placeholder="Paciente, institución o descripción"
                            onChange={e => actions.setSearch(e.target.value)} />
                    </label>
                    <Button size="sm" variant="ghost" onClick={actions.resetFilters} title="Volver a este mes sin filtros">
                        Limpiar
                    </Button>
                </div>
            </header>

            <div className="finance-ledger__totals">
                <span>{ledger.total} {ledger.total === 1 ? 'movimiento' : 'movimientos'}</span>
                <span>Cobrado <strong>{formatMoney(ledger.totals.income)}</strong></span>
                <span>Gastos <strong>{formatMoney(ledger.totals.expense)}</strong></span>
                <span>Entregado <strong>{formatMoney(ledger.totals.delivered)}</strong></span>
            </div>

            {error && <div className="finance-ledger__error">{error}</div>}

            <div className="finance-ledger__scroll">
                <table className={`finance-ledger__table ${loading ? 'finance-ledger__table--loading' : ''}`}>
                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Concepto</th>
                            <th>Medio</th>
                            <th>Estado</th>
                            <th className="finance-ledger__num">Monto</th>
                            {canManage && <th className="finance-ledger__num">Acciones</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {ledger.rows.length === 0 ? (
                            <tr>
                                <td colSpan={colSpan} className="finance-ledger__empty">
                                    {loading ? 'Cargando…' : 'No hay movimientos con estos filtros.'}
                                </td>
                            </tr>
                        ) : ledger.rows.map(row => {
                            const when = splitDateTime(row.transaction_date);
                            const who = row.institution_name && !row.patient_name
                                ? row.institution_name
                                : [row.patient_name, row.institution_name].filter(Boolean).join(' · ');
                            const sign = row.kind === 'income' ? '+' : row.kind === 'other' ? '' : '−';
                            return (
                                <tr key={row.id} className={row.status === 'void' ? 'finance-ledger__row--void' : ''}>
                                    <td className="finance-ledger__date">
                                        <div>{when.date}</div>
                                        <div className="finance-ledger__muted">{when.time}</div>
                                    </td>
                                    <td>
                                        <div className="finance-ledger__concept">
                                            <span className={`finance-ledger__kind finance-ledger__kind--${row.kind}`}>
                                                {row.appointment_id ? 'Turno' : row.request_id ? 'Solicitud' : KIND_LABELS[row.kind]}
                                            </span>
                                            <span>{describe(row.description) || '-'}</span>
                                        </div>
                                        {(who || row.doctor_name) && (
                                            <div className="finance-ledger__muted">
                                                {[who, row.doctor_name].filter(Boolean).join(' — ')}
                                            </div>
                                        )}
                                    </td>
                                    <td>{methodLabel(row)}</td>
                                    <td>
                                        <Badge variant={getStatusBadge('tone', statusTone(row)).variant} size="sm">
                                            {statusLabel(row)}
                                        </Badge>
                                    </td>
                                    <td className={`finance-ledger__num finance-ledger__amount finance-ledger__amount--${row.kind}`}>
                                        {sign}{formatMoney(row.amount)}
                                    </td>
                                    {canManage && (
                                        <td className="finance-ledger__num">
                                            <div className="finance-ledger__actions">
                                                {row.proof_file && (
                                                    <a className="finance-ledger__link" href={row.proof_file} target="_blank" rel="noreferrer" title="Ver comprobante">
                                                        <Icon name="DOCUMENTS" size="md" />
                                                    </a>
                                                )}
                                                {row.invoice_number ? (
                                                    <span className="finance-ledger__muted" title="Factura">
                                                        {String(row.invoice_punto_vta || 0).padStart(4, '0')}-{String(row.invoice_number).padStart(8, '0')}
                                                    </span>
                                                ) : row.type === 'income_patient' && row.status === 'paid' && (
                                                    <Button size="sm-compact" variant="ghost" title="Facturar" icon={<Icon size="sm" name="REPORTS" />}
                                                        onClick={() => actions.generateInvoice(row)} />
                                                )}
                                                {row.status === 'paid' && (
                                                    <Button size="sm-compact" variant="ghost" title="Sincronizar con Google" icon={<Icon size="sm" name="SYNC" />}
                                                        onClick={() => actions.syncGoogle(row)} />
                                                )}
                                                {row.status !== 'void' && (
                                                    <Button size="sm-compact" variant="ghost" title="Editar" icon={<Icon size="sm" name="EDIT" />}
                                                        onClick={() => actions.setEditingTx({ ...row })} />
                                                )}
                                                {row.status === 'paid' && (
                                                    <Button size="sm-compact" variant="ghost" title="Anular (queda en la historia con el motivo)"
                                                        icon={<Icon size="sm" name="CANCEL" />} onClick={() => actions.openVoid(row)} />
                                                )}
                                                {row.status === 'pending' && (
                                                    <Button size="sm-compact" variant="ghost" title="Borrar" icon={<Icon size="sm" name="DELETE" />}
                                                        onClick={() => actions.deleteTx(row)} />
                                                )}
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {totalPages > 1 && (
                <footer className="finance-ledger__pager">
                    <Button size="sm" variant="secondary" disabled={page <= 1 || loading}
                        icon={<Icon size="sm" name="CHEVRON_LEFT" />} onClick={() => actions.setPage(page - 1)}>
                        Anterior
                    </Button>
                    <span>Página {page} de {totalPages}</span>
                    <Button size="sm" variant="secondary" disabled={page >= totalPages || loading}
                        onClick={() => actions.setPage(page + 1)}>
                        Siguiente
                    </Button>
                </footer>
            )}
        </section>
    );
};

export default FinanceLedger;
