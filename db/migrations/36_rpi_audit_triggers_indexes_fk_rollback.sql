-- Rollback de la migration 36 (triggers de auditoría + índices + fk_transaction_rental).
-- Ejecutar solo si la migración causa problemas y antes de restaurar el dump del día.

DROP TRIGGER IF EXISTS `trg_audit_transaction_delete`;
DROP TRIGGER IF EXISTS `trg_audit_transaction_update`;
DROP TRIGGER IF EXISTS `trg_audit_transaction_insert`;
DROP TRIGGER IF EXISTS `trg_office_rental_insert`;

ALTER TABLE `transactions` DROP FOREIGN KEY `fk_transaction_rental`;
ALTER TABLE `transactions` DROP INDEX `fk_transaction_rental`;
ALTER TABLE `transactions` DROP INDEX `idx_transactions_request_status_amount`;
ALTER TABLE `transactions` DROP INDEX `idx_transactions_appointment_status_withdrawal`;
ALTER TABLE `transactions` DROP INDEX `idx_patient_debt`;
ALTER TABLE `transactions` DROP INDEX `idx_finance_reconcile`;

ALTER TABLE `patients` DROP INDEX `idx_patients_search`;
ALTER TABLE `patients` DROP INDEX `idx_patients_phone`;
ALTER TABLE `patients` DROP INDEX `idx_patients_full_name`;
ALTER TABLE `patients` DROP INDEX `idx_patients_dni`;
