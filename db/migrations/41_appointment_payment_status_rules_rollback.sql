-- Migration 41 Rollback: vuelve al cálculo anterior (definición de producción al 2026-12-07,
-- idéntica a db/schema/01-schema.sql) y quita la función y el trigger nuevos.
-- No revierte estados de pago ya recalculados (para eso: respaldo previo al recálculo).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';
DROP TRIGGER IF EXISTS `trg_appointment_payment_status_on_change`;
DROP PROCEDURE IF EXISTS `sp_sync_appointment_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_appointment_payment_status`(
    IN p_appointment_id INT
)
BEGIN
    DECLARE v_cost           DECIMAL(10,2) DEFAULT 0;
    DECLARE v_paid_amount    DECIMAL(10,2) DEFAULT 0;
    DECLARE v_pending_amount DECIMAL(10,2) DEFAULT 0;
    DECLARE v_bonified_count INT DEFAULT 0;
    DECLARE v_total_rows     INT DEFAULT 0;
    DECLARE v_new_status     VARCHAR(50);
    DECLARE v_is_paid        TINYINT DEFAULT 0;

    
    SELECT COALESCE(cost, 0) INTO v_cost
    FROM appointments
    WHERE id = p_appointment_id;

    
    SELECT
        COUNT(*),
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN method = 'bonified' OR amount = 0 THEN 1 ELSE 0 END), 0)
    INTO v_total_rows, v_paid_amount, v_pending_amount, v_bonified_count
    FROM transactions
    WHERE appointment_id = p_appointment_id;

    
    IF v_total_rows = 0 THEN
        SET v_new_status = 'pending';
        SET v_is_paid = 0;
    ELSEIF v_bonified_count = v_total_rows THEN
        SET v_new_status = 'paid';
        SET v_is_paid = 1;
    
    ELSEIF v_pending_amount > 0 THEN
        IF v_paid_amount > 0 THEN
            SET v_new_status = 'partial';
        ELSE
            SET v_new_status = 'debt';
        END IF;
        SET v_is_paid = 0;
    
    ELSEIF v_paid_amount >= v_cost THEN
        SET v_new_status = 'paid';
        SET v_is_paid = 1;
    ELSEIF v_paid_amount > 0 THEN
        SET v_new_status = 'partial';
        SET v_is_paid = 0;
    ELSE
        SET v_new_status = 'pending';
        SET v_is_paid = 0;
    END IF;

    UPDATE appointments
    SET
        payment_status = v_new_status,
        is_paid        = v_is_paid
    WHERE id = p_appointment_id;
END //
DELIMITER ;
DROP FUNCTION IF EXISTS `fn_appointment_payment_status`;
SET sql_mode = @saved_sql_mode;
