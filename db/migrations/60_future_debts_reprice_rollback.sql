-- Rollback de la migración 60: fn_debt_state vuelve a la versión de la 46 (pedidos sin hacer
-- cuentan como deuda) y se quitan los recálculos. Las deudas ya recalculadas quedan como están.
SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';
DROP PROCEDURE IF EXISTS `sp_reprice_future`;
DROP PROCEDURE IF EXISTS `sp_reprice_request`;
DROP FUNCTION IF EXISTS `fn_debt_state`;
DELIMITER //
CREATE FUNCTION `fn_debt_state`(
    p_appointment_id INT, p_request_id INT, p_rental_id INT
) RETURNS VARCHAR(20)
    READS SQL DATA
BEGIN
    DECLARE v_status VARCHAR(20);
    DECLARE v_confirmed DATETIME;
    DECLARE v_pay VARCHAR(10);
    DECLARE v_bonified TINYINT;
    DECLARE v_req_pay VARCHAR(20);
    DECLARE v_found INT DEFAULT 0;

    IF p_appointment_id IS NOT NULL THEN
        SELECT COUNT(*), MAX(status), MAX(confirmed_at), MAX(payment_status), MAX(COALESCE(bonified, 0))
          INTO v_found, v_status, v_confirmed, v_pay, v_bonified
          FROM appointments WHERE id = p_appointment_id;
        IF v_found = 0 THEN RETURN 'unlinked'; END IF;
        IF v_bonified = 1 THEN RETURN 'not_applicable'; END IF;
        IF v_status IN ('arrived', 'completed', 'attended') OR (v_status = 'absent' AND v_confirmed IS NOT NULL) THEN
            RETURN IF(fn_appointment_payment_status(p_appointment_id, v_status, v_confirmed, v_pay) IN ('debt', 'partial'),
                      'owed', 'not_applicable');
        END IF;
        IF v_status IN ('pending', 'confirmed', 'rescheduled', 'reserved') THEN RETURN 'scheduled'; END IF;
        RETURN 'not_applicable';
    END IF;
    IF p_request_id IS NOT NULL THEN
        SELECT COUNT(*), MAX(payment_status) INTO v_found, v_req_pay FROM medical_requests WHERE id = p_request_id;
        IF v_found = 0 THEN RETURN 'unlinked'; END IF;
        RETURN IF(v_req_pay IN ('paid', 'bonified'), 'not_applicable', 'owed');
    END IF;
    IF p_rental_id IS NOT NULL THEN RETURN 'owed'; END IF;
    RETURN 'unlinked';
END //
DELIMITER ;
SET sql_mode = @saved_sql_mode;
