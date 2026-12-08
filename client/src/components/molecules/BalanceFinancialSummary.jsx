import React from 'react';
import { formatMoney } from '../../utils/format';

/**
 * BalanceFinancialSummary Molecule.
 * Displays a detailed breakdown of income and net results for a specific period.
 */
const BalanceFinancialSummary = ({
    totalAppts,
    totalPres,
    totalLicenses,
    totalCertificates,
    otherOrPastIncome,
    totalIncome,
    totalWithdrawals,
    netTotal,
    t
}) => {
    return (
        <section className="balance-view__card balance-view__card--summary">
            <h3 className="balance-view__card-title">Resumen Financiero</h3>

            <div className="balance-view__summary-item">
                <span>Total Turnos:</span>
                <span className="balance-view__amount balance-view__amount--positive">
                    {formatMoney(totalAppts)}
                </span>
            </div>

            <div className="balance-view__summary-item">
                <span>Total Recetas:</span>
                <span className="balance-view__amount balance-view__amount--positive">
                    {formatMoney(totalPres)}
                </span>
            </div>

            <div className="balance-view__summary-item">
                <span>Total Licencias:</span>
                <span className="balance-view__amount balance-view__amount--positive">
                    {formatMoney(totalLicenses)}
                </span>
            </div>

            <div className="balance-view__summary-item">
                <span>Total Certificados:</span>
                <span className="balance-view__amount balance-view__amount--positive">
                    {formatMoney(totalCertificates)}
                </span>
            </div>

            {otherOrPastIncome > 0 && (
                <div className="balance-view__summary-item">
                    <span>Otros Ingresos / Cobro Deudas:</span>
                    <span className="balance-view__amount balance-view__amount--positive">
                        {formatMoney(otherOrPastIncome)}
                    </span>
                </div>
            )}

            <div className="balance-view__summary-item balance-view__summary-item--subtotal">
                <span>SUBTOTAL INGRESOS:</span>
                <span>{formatMoney(totalIncome)}</span>
            </div>

            <div className="balance-view__summary-item balance-view__summary-item--withdrawals">
                <span>(+) Retiros Doctora:</span>
                <span>{formatMoney(totalWithdrawals)}</span>
            </div>

            <div className="balance-view__summary-item balance-view__summary-item--net">
                <span>RESULTADO NETO:</span>
                <span>{formatMoney(netTotal)}</span>
            </div>
        </section>
    );
};

export default BalanceFinancialSummary;
