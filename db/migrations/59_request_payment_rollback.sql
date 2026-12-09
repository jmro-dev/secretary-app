-- Rollback de la migración 59: vuelve el estado de pago de pedidos de antes (contaba anulados)
-- y se quitan el cobro de pedidos por la base. Los cobros ya registrados quedan como están.
DROP PROCEDURE IF EXISTS `sp_pay_request_debt`;
DROP FUNCTION IF EXISTS `fn_request_patient_pending`;
DROP PROCEDURE IF EXISTS `sp_sync_request_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_request_payment_status`(IN p_request_id INT)
    CONTAINS SQL
BEGIN
    DECLARE v_total_amount   DECIMAL(15,2) DEFAULT 0;
    DECLARE v_paid_amount    DECIMAL(15,2) DEFAULT 0;
    DECLARE v_pending_amount DECIMAL(15,2) DEFAULT 0;
    DECLARE v_bonified_count INT DEFAULT 0;
    DECLARE v_total_rows     INT DEFAULT 0;
    DECLARE v_new_status     VARCHAR(50);
    DECLARE v_debt_amount    DECIMAL(15,2) DEFAULT 0;

    SELECT
        COUNT(*)                                           INTO v_total_rows
    FROM transactions
    WHERE request_id = p_request_id;

    SELECT
        COALESCE(SUM(amount), 0)                           INTO v_total_amount
    FROM transactions
    WHERE request_id = p_request_id;

    SELECT
        COALESCE(SUM(CASE WHEN status = 'paid'    THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN method = 'bonified' OR amount = 0 THEN 1 ELSE 0 END), 0)
    INTO v_paid_amount, v_pending_amount, v_bonified_count
    FROM transactions
    WHERE request_id = p_request_id;

    
    IF v_total_rows = 0 THEN
        SET v_new_status = 'pending';
        SET v_debt_amount = 0;
    ELSEIF v_bonified_count = v_total_rows THEN
        SET v_new_status = 'bonified';
        SET v_debt_amount = 0;
    ELSEIF v_pending_amount = 0 THEN
        SET v_new_status = 'paid';
        SET v_debt_amount = 0;
    ELSEIF v_paid_amount = 0 THEN
        SET v_new_status = 'debt';
        SET v_debt_amount = v_pending_amount;
    ELSE
        SET v_new_status = 'partial';
        SET v_debt_amount = v_pending_amount;
    END IF;

    UPDATE medical_requests
    SET
        payment_status = v_new_status,
        debt_amount    = v_debt_amount
    WHERE id = p_request_id;
END //
DELIMITER ;
