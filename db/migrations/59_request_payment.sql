-- Migration 59: cobro de pedidos (recetas, licencias, certificados) por la base.
-- Origen: revisión 2026-12-09. Requiere: 53. Rollback: 59_request_payment_rollback.sql
--
-- Antes el cobro de un pedido iba por el modal "Nueva transacción": borraba la deuda del pedido y
-- registraba cualquier monto (se podía cobrar de más o dos veces). Ahora:
--   1. fn_request_patient_pending(pedido): lo que debe el paciente por el pedido.
--   2. sp_pay_request_debt(pedido, monto, medio, prefijo): imputa el pago a esas deudas (la más vieja
--      primero; si alcanza para parte, el resto queda pendiente) y rechaza si supera lo que se debe.
--   3. sp_sync_request_payment_status: respeta un pedido bonificado a mano mientras no tenga deuda (y
--      uno "pagado" sin ningún movimiento, datos viejos); ya no cuenta los movimientos ANULADOS (antes un pedido cuya
--      deuda se anuló podía figurar "pagado" o "bonificado") y guarda el medio del último pago. El
--      servidor lo usa en vez de calcular el estado por su cuenta.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_sync_request_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_request_payment_status`(IN p_request_id INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_total_rows INT DEFAULT 0;
    DECLARE v_paid DECIMAL(15,2) DEFAULT 0;
    DECLARE v_pending DECIMAL(15,2) DEFAULT 0;
    DECLARE v_bonified INT DEFAULT 0;
    DECLARE v_status VARCHAR(20);
    DECLARE v_current VARCHAR(20);
    DECLARE v_void_rows INT DEFAULT 0;

    SELECT payment_status INTO v_current FROM medical_requests WHERE id = p_request_id;
    SELECT COUNT(*) INTO v_void_rows FROM transactions WHERE request_id = p_request_id AND status = 'void';

    SELECT COUNT(*),
           COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN method = 'bonified' OR amount = 0 THEN 1 ELSE 0 END), 0)
      INTO v_total_rows, v_paid, v_pending, v_bonified
      FROM transactions
     WHERE request_id = p_request_id AND status <> 'void';

    IF v_current = 'bonified' AND v_pending = 0 THEN
        -- Bonificado a mano (muchos sin ningún movimiento): se respeta mientras no haya deuda.
        SET v_status = 'bonified';
    ELSEIF v_total_rows = 0 AND v_void_rows = 0 AND v_current = 'paid' THEN
        -- Pagado sin movimientos (datos viejos): no hay nada que recalcular.
        SET v_status = 'paid';
    ELSEIF v_total_rows = 0 THEN
        SET v_status = 'pending', v_pending = 0;
    ELSEIF v_bonified = v_total_rows THEN
        SET v_status = 'bonified', v_pending = 0;
    ELSEIF v_pending = 0 THEN
        SET v_status = 'paid';
    ELSEIF v_paid = 0 THEN
        SET v_status = 'debt';
    ELSE
        SET v_status = 'partial';
    END IF;

    UPDATE medical_requests
       SET payment_status = v_status, debt_amount = v_pending,
           payment_method = COALESCE((SELECT method FROM transactions
                                       WHERE request_id = p_request_id AND status = 'paid'
                                       ORDER BY transaction_date DESC, id DESC LIMIT 1), payment_method)
     WHERE id = p_request_id;
END //
DELIMITER ;

DROP FUNCTION IF EXISTS `fn_request_patient_pending`;
DELIMITER //
CREATE FUNCTION `fn_request_patient_pending`(p_request_id INT) RETURNS DECIMAL(10,2)
    READS SQL DATA
BEGIN
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    SELECT COALESCE(SUM(amount), 0) INTO v_pending
      FROM transactions
     WHERE request_id = p_request_id AND status = 'pending'
       AND institution_id IS NULL AND coverage_id IS NULL AND COALESCE(is_withdrawal, 0) = 0;
    RETURN v_pending;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_pay_request_debt`;
DELIMITER //
CREATE PROCEDURE `sp_pay_request_debt`(
    IN p_request_id INT,
    IN p_amount DECIMAL(10,2),
    IN p_method VARCHAR(50),
    IN p_description_prefix VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_status VARCHAR(20);
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    DECLARE v_remaining DECIMAL(10,2);
    DECLARE v_prefix VARCHAR(100);
    DECLARE v_msg VARCHAR(255);
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_id INT;
    DECLARE v_amount DECIMAL(10,2);
    DECLARE v_desc VARCHAR(255);
    DECLARE cur_debts CURSOR FOR
        SELECT id, amount, description FROM transactions
         WHERE request_id = p_request_id AND status = 'pending'
           AND institution_id IS NULL AND coverage_id IS NULL AND COALESCE(is_withdrawal, 0) = 0
         ORDER BY transaction_date ASC, id ASC
           FOR UPDATE;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    SELECT status INTO v_status FROM medical_requests WHERE id = p_request_id;
    IF v_status IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El pedido no existe.';
    END IF;
    IF v_status = 'rejected' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El pedido está rechazado: no se cobra.';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto a pagar tiene que ser mayor a cero.';
    END IF;
    IF p_method IS NULL OR TRIM(p_method) = '' OR p_method IN ('on_account', 'bonified') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí un medio de pago válido.';
    END IF;

    SET v_pending = fn_request_patient_pending(p_request_id);
    IF v_pending <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El paciente no debe nada de este pedido.';
    END IF;
    IF p_amount > v_pending THEN
        SET v_msg = CONCAT('El monto ($', FORMAT(p_amount, 2, 'es_AR'), ') supera lo que debe el paciente ($',
                           FORMAT(v_pending, 2, 'es_AR'), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    SET v_prefix = COALESCE(NULLIF(TRIM(p_description_prefix), ''), 'Pago del pedido');
    SET v_remaining = p_amount;

    OPEN cur_debts;
    read_loop: LOOP
        FETCH cur_debts INTO v_id, v_amount, v_desc;
        IF done OR v_remaining <= 0 THEN
            LEAVE read_loop;
        END IF;
        IF v_remaining >= v_amount THEN
            UPDATE transactions
               SET status = 'paid', method = p_method, transaction_date = v_local_now,
                   description = LEFT(CONCAT(v_prefix, ': ', COALESCE(v_desc, '')), 255)
             WHERE id = v_id;
            SET v_remaining = v_remaining - v_amount;
        ELSE
            INSERT INTO transactions (type, amount, description, transaction_date, related_user_id, doctor_id,
                                      method, status, request_id, appointment_id, institution_id)
            SELECT type, v_amount - v_remaining, description, transaction_date, related_user_id, doctor_id,
                   'on_account', 'pending', request_id, appointment_id, NULL
              FROM transactions WHERE id = v_id;
            UPDATE transactions
               SET status = 'paid', amount = v_remaining, method = p_method, transaction_date = v_local_now,
                   description = LEFT(CONCAT(v_prefix, ' (parcial): ', COALESCE(v_desc, '')), 255)
             WHERE id = v_id;
            SET v_remaining = 0;
        END IF;
    END LOOP;
    CLOSE cur_debts;

    CALL sp_sync_request_payment_status(p_request_id);

    SELECT p_amount - v_remaining AS paid, fn_request_patient_pending(p_request_id) AS pending_after;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
