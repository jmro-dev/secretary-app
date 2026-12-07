import React from 'react';
import { useFinancesPageController } from '../controllers/useFinancesPageController';

import MainLayout from '../components/templates/MainLayout';
import Button from '../components/atoms/Button';
import Icon from '../components/atoms/Icon';
import Select from '../components/atoms/Select';

import FinanceCashPanel from '../components/organisms/FinanceCashPanel';
import FinanceSummary from '../components/molecules/FinanceSummary';
import FinanceLedger from '../components/organisms/FinanceLedger';
import TransactionModal from '../components/molecules/TransactionModal';
import EditTransactionModal from '../components/organisms/EditTransactionModal';
import CashDeliverModal from '../components/molecules/CashDeliverModal';
import VoidTransactionModal from '../components/molecules/VoidTransactionModal';

import './Finances.css';

/**
 * Finanzas: caja por médico y medio, días sin entregar, resumen y movimientos.
 * Los números salen de la base (migraciones 46 y 47); la pantalla no calcula plata.
 */
const Finances = () => {
    const c = useFinancesPageController();
    const { actions } = c;

    if (!c.canSee) {
        return (
            <MainLayout>
                <div className="finances-page">
                    <header className="dashboard-header">
                        <h1 className="dashboard-header__title">Finanzas</h1>
                    </header>
                    <p className="finances-page__muted">Finanzas está disponible para secretaría y administración.</p>
                </div>
            </MainLayout>
        );
    }

    const doctorOptions = [
        { value: '', label: 'Todos los médicos' },
        ...c.doctors.map(d => ({ value: String(d.id), label: d.full_name }))
    ];

    return (
        <MainLayout wide>
            <div className="finances-page">
                <header className="finances-page__header">
                    <div>
                        <h1 className="dashboard-header__title">Finanzas</h1>
                        <p className="dashboard-header__subtitle">Caja, entregas y movimientos.</p>
                    </div>
                    <div className="finances-page__toolbar">
                        <Select value={c.doctorId} options={doctorOptions} onChange={e => c.selectDoctor(e.target.value)} />
                        <Button variant="secondary" icon={<Icon name="SYNC" size="1.1rem" />} onClick={actions.reloadAll} title="Actualizar" />
                        <Button variant="primary" icon={<Icon name="ADD" size="1.1rem" />} onClick={actions.openNewTx}>
                            Nuevo movimiento
                        </Button>
                    </div>
                </header>

                <FinanceCashPanel
                    cash={c.cash}
                    loading={c.cashLoading}
                    error={c.cashError}
                    busy={c.busy}
                    onDeliver={actions.openDeliver}
                    onCloseUntil={actions.closeUntil}
                    onRetry={actions.reloadAll}
                />

                <FinanceSummary summary={c.summary} />

                <FinanceLedger
                    ledger={c.ledger}
                    loading={c.ledgerLoading}
                    error={c.ledgerError}
                    filters={c.filters}
                    search={c.search}
                    page={c.page}
                    pageSize={c.pageSize}
                    canManage={c.canManage}
                    actions={actions}
                />

                <TransactionModal
                    isOpen={c.newTxOpen}
                    initialData={c.doctorId ? { doctorId: parseInt(c.doctorId, 10) } : null}
                    onClose={actions.closeNewTx}
                    onSuccess={actions.reloadAll}
                />

                {c.editingTx && (
                    <EditTransactionModal
                        isOpen={!!c.editingTx}
                        onClose={() => actions.setEditingTx(null)}
                        onSave={actions.saveEdit}
                        transaction={c.editingTx}
                        setTransaction={actions.setEditingTx}
                        settings={c.settings}
                        user={c.user}
                        t={c.t}
                    />
                )}

                <CashDeliverModal target={c.deliverTarget} onClose={actions.closeDeliver} onConfirm={actions.deliver} />
                <VoidTransactionModal row={c.voidTarget} onClose={actions.closeVoid} onConfirm={actions.voidTx} />
            </div>
        </MainLayout>
    );
};

export default Finances;
