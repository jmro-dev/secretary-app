-- Migration 36: triggers de auditoría + índices + fk_transaction_rental
-- Origen: auditoría RPi 2026-12-05 (issues #750/#755).
-- Aplicar en ventana de mantenimiento; DDL no es transaccional en MariaDB.
-- Rollback: DROP TRIGGER ...; DROP INDEX ...; ALTER TABLE transactions DROP FOREIGN KEY fk_transaction_rental;

DROP TRIGGER IF EXISTS `trg_office_rental_insert`;
DELIMITER ;;
CREATE TRIGGER trg_office_rental_insert
AFTER INSERT ON office_rentals
FOR EACH ROW
BEGIN
    INSERT INTO transactions (
        type,
        amount,
        description,
        doctor_id,
        status,
        method,
        is_withdrawal,
        related_user_id,
        transaction_date,
        rental_id
    ) VALUES (
        'income_rental',
        NEW.cost,
        CONCAT('Alquiler de Consultorio (Reserva): ', NEW.rental_date),
        NEW.doctor_id,
        CASE WHEN NEW.cost = 0 THEN 'paid' ELSE 'pending' END,
        CASE WHEN NEW.cost = 0 THEN 'bonified' ELSE 'on_account' END,
        0,
        (SELECT user_id FROM doctors WHERE id = NEW.doctor_id),
        NOW(),
        NEW.id
    );
END
;;
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_audit_transaction_insert`;
DELIMITER ;;
CREATE TRIGGER trg_audit_transaction_insert
AFTER INSERT ON transactions
FOR EACH ROW
BEGIN
    
    INSERT INTO transaction_audits (transaction_id, action, new_amount, new_status, changed_at)
    VALUES (NEW.id, 'INSERT', NEW.amount, NEW.status, NOW());

    
    IF NEW.appointment_id IS NOT NULL THEN
        CALL sp_sync_appointment_payment_status(NEW.appointment_id);
    END IF;
    IF NEW.rental_id IS NOT NULL THEN
        CALL sp_sync_rental_payment_status(NEW.rental_id);
    END IF;
    IF NEW.request_id IS NOT NULL THEN
        CALL sp_sync_request_payment_status(NEW.request_id);
    END IF;
END
;;
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_audit_transaction_update`;
DELIMITER ;;
CREATE TRIGGER trg_audit_transaction_update
AFTER UPDATE ON transactions
FOR EACH ROW
BEGIN
    
    IF OLD.amount != NEW.amount OR OLD.status != NEW.status THEN
        INSERT INTO transaction_audits (transaction_id, action, old_amount, new_amount, old_status, new_status, changed_at)
        VALUES (NEW.id, 'UPDATE', OLD.amount, NEW.amount, OLD.status, NEW.status, NOW());
    END IF;

    
    IF NEW.appointment_id IS NOT NULL THEN
        CALL sp_sync_appointment_payment_status(NEW.appointment_id);
    END IF;
    IF OLD.appointment_id IS NOT NULL AND (NEW.appointment_id IS NULL OR OLD.appointment_id != NEW.appointment_id) THEN
        CALL sp_sync_appointment_payment_status(OLD.appointment_id);
    END IF;

    
    IF NEW.rental_id IS NOT NULL THEN
        CALL sp_sync_rental_payment_status(NEW.rental_id);
    END IF;
    IF OLD.rental_id IS NOT NULL AND (NEW.rental_id IS NULL OR OLD.rental_id != NEW.rental_id) THEN
        CALL sp_sync_rental_payment_status(OLD.rental_id);
    END IF;

    
    IF NEW.request_id IS NOT NULL THEN
        CALL sp_sync_request_payment_status(NEW.request_id);
    END IF;
    IF OLD.request_id IS NOT NULL AND (NEW.request_id IS NULL OR OLD.request_id != NEW.request_id) THEN
        CALL sp_sync_request_payment_status(OLD.request_id);
    END IF;
END
;;
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_audit_transaction_delete`;
DELIMITER ;;
CREATE TRIGGER trg_audit_transaction_delete
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
    
    INSERT INTO transaction_audits (transaction_id, action, old_amount, old_status, changed_at)
    VALUES (OLD.id, 'DELETE', OLD.amount, OLD.status, NOW());

    
    IF OLD.appointment_id IS NOT NULL THEN
        CALL sp_sync_appointment_payment_status(OLD.appointment_id);
    END IF;
    IF OLD.rental_id IS NOT NULL THEN
        CALL sp_sync_rental_payment_status(OLD.rental_id);
    END IF;
    IF OLD.request_id IS NOT NULL THEN
        CALL sp_sync_request_payment_status(OLD.request_id);
    END IF;
END
;;
DELIMITER ;

ALTER TABLE `patients`
  ADD INDEX `idx_patients_dni` (`dni`),
  ADD INDEX `idx_patients_full_name` (`full_name`),
  ADD INDEX `idx_patients_phone` (`phone`),
  ADD FULLTEXT INDEX `idx_patients_search` (`full_name`,`dni`,`phone`);

ALTER TABLE `transactions`
  ADD INDEX `idx_finance_reconcile` (`transaction_date`,`status`,`doctor_id`,`method`),
  ADD INDEX `idx_patient_debt` (`related_user_id`,`status`,`amount`),
  ADD INDEX `idx_transactions_appointment_status_withdrawal` (`appointment_id`,`status`,`is_withdrawal`),
  ADD INDEX `idx_transactions_request_status_amount` (`request_id`,`status`,`amount`),
  ADD CONSTRAINT `fk_transaction_rental` FOREIGN KEY (`rental_id`)
    REFERENCES `office_rentals` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT;
