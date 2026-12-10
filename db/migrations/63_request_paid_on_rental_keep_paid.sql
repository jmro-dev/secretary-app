-- Migration 63: cobro de pedidos con su fecha real; alquileres que se pueden crear y no se llevan sus cobros al borrarse.
-- Origen: revisión 2026-12-09. Requiere: 59 y 61. Rollback: 63_request_paid_on_rental_keep_paid_rollback.sql
--
--   1. fn_request_day(pedido): el día del pedido (hora local): cuando se hizo o, si no figura, cuando se pidió.
--   2. sp_pay_request_debt_on(pedido, monto, medio, prefijo, fecha): igual que sp_pay_request_debt (59) con
--      la fecha en que se cobró de verdad, como sp_pay_appointment_debt_on (61) para turnos. Un día anterior
--      = cobro que se olvidó registrar: queda en ese día (en la caja de ese día). Nunca futuro ni de hace
--      más de 120 días. sp_pay_request_debt queda como antes (hoy). El precio del día del pedido lo pone
--      el servidor al generar la deuda (sp_quote_price con fn_request_day).
--   3. Alquileres: la FK transactions.rental_id pasaba a CASCADE: borrar un alquiler borraba también sus
--      cobros, incluso los pagados (un borrado en cascada no dispara trg_transactions_keep_paid). Ahora es
--      RESTRICT y trg_office_rentals_keep_paid rechaza borrar un alquiler con cobros pagados; si solo tiene
--      deuda pendiente, la borra (no hay nada registrado) y lo anulado queda en la historia sin el alquiler.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ---------------------------------------------------------------- 1. día del pedido
DROP FUNCTION IF EXISTS `fn_request_day`;
DELIMITER //
CREATE FUNCTION `fn_request_day`(p_request_id INT) RETURNS DATE
    READS SQL DATA
BEGIN
    DECLARE v_at DATETIME;
    -- Las fechas de medical_requests se guardan en UTC; el día es el de Argentina (UTC-3).
    SELECT COALESCE(completed_at, created_at) - INTERVAL 3 HOUR INTO v_at
      FROM medical_requests WHERE id = p_request_id;
    RETURN DATE(v_at);
END //
DELIMITER ;

-- ---------------------------------------------------------------- 2. cobro con fecha real
DROP PROCEDURE IF EXISTS `sp_pay_request_debt_on`;
DELIMITER //
CREATE PROCEDURE `sp_pay_request_debt_on`(
    IN p_request_id INT,
    IN p_amount DECIMAL(10,2),
    IN p_method VARCHAR(50),
    IN p_description_prefix VARCHAR(100),
    IN p_paid_on DATE
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_status VARCHAR(20);
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    DECLARE v_remaining DECIMAL(10,2);
    DECLARE v_prefix VARCHAR(100);
    DECLARE v_msg VARCHAR(255);
    DECLARE v_paid_at DATETIME;
    DECLARE v_req_at DATETIME;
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

    SELECT status, COALESCE(completed_at, created_at) - INTERVAL 3 HOUR INTO v_status, v_req_at
      FROM medical_requests WHERE id = p_request_id;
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

    -- Fecha real del cobro: NULL u hoy = ahora. Un día anterior = se olvidó registrarlo: queda en ese día,
    -- a la hora del pedido si es el mismo día. Si ese día ya se entregó, la caja lo muestra pendiente de entregar.
    IF p_paid_on IS NOT NULL AND p_paid_on > DATE(v_local_now) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha del cobro no puede ser futura.';
    END IF;
    IF p_paid_on IS NOT NULL AND p_paid_on < DATE(v_local_now) - INTERVAL 120 DAY THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha del cobro es de hace más de 120 días.';
    END IF;
    IF p_paid_on IS NULL OR p_paid_on = DATE(v_local_now) THEN
        SET v_paid_at = v_local_now;
    ELSE
        SET v_paid_at = IF(DATE(v_req_at) = p_paid_on, v_req_at, TIMESTAMP(p_paid_on, '12:00:00'));
    END IF;

    SET v_prefix = COALESCE(NULLIF(TRIM(p_description_prefix), ''), 'Pago del pedido');
    IF DATE(v_paid_at) < DATE(v_local_now) THEN
        SET v_prefix = LEFT(CONCAT(v_prefix, ' (registrado el ', DATE_FORMAT(v_local_now, '%d/%m/%Y'), ')'), 100);
    END IF;
    SET v_remaining = p_amount;

    OPEN cur_debts;
    read_loop: LOOP
        FETCH cur_debts INTO v_id, v_amount, v_desc;
        IF done OR v_remaining <= 0 THEN
            LEAVE read_loop;
        END IF;
        IF v_remaining >= v_amount THEN
            UPDATE transactions
               SET status = 'paid', method = p_method, transaction_date = v_paid_at,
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
               SET status = 'paid', amount = v_remaining, method = p_method, transaction_date = v_paid_at,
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
    CALL sp_pay_request_debt_on(p_request_id, p_amount, p_method, p_description_prefix, NULL);
END //
DELIMITER ;

-- ---------------------------------------------------------------- 3. alquileres
DROP TRIGGER IF EXISTS `trg_office_rentals_keep_paid`;
DELIMITER //
CREATE TRIGGER `trg_office_rentals_keep_paid` BEFORE DELETE ON `office_rentals`
FOR EACH ROW
BEGIN
    IF EXISTS (SELECT 1 FROM transactions WHERE rental_id = OLD.id AND status = 'paid') THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'El alquiler tiene cobros registrados: no se borra (anulá los cobros primero).';
    END IF;
    -- El alquiler se está borrando: sp_sync_rental_payment_status no lo toca (evita el error 1442).
    SET @rental_busy_id = OLD.id;
    -- Deuda sin cobrar: no hay nada registrado, se va con el alquiler.
    DELETE FROM transactions WHERE rental_id = OLD.id AND status = 'pending';
    -- Lo anulado queda en la historia, sin el alquiler que ya no existe.
    UPDATE transactions
       SET rental_id = NULL,
           description = LEFT(CONCAT(COALESCE(description, ''), ' [alquiler #', OLD.id, ' borrado]'), 255)
     WHERE rental_id = OLD.id;
    SET @rental_busy_id = NULL;
END //
DELIMITER ;

ALTER TABLE `transactions` DROP FOREIGN KEY `fk_transaction_rental`;
ALTER TABLE `transactions` ADD CONSTRAINT `fk_transaction_rental`
    FOREIGN KEY (`rental_id`) REFERENCES `office_rentals` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------------------------------------------------------------- 4. alta de alquiler
-- Crear un alquiler fallaba siempre (error 1442, viene del esquema base): trg_office_rental_insert genera el
-- cobro, el trigger de auditoría de transactions llama a sp_sync_rental_payment_status y ese procedimiento
-- hace UPDATE office_rentals, la misma tabla del INSERT. Ahora el alta marca el alquiler que está creando
-- (@rental_busy_id, también al borrarlo) y el procedimiento no lo toca; is_paid del alta lo pone un BEFORE INSERT (costo 0 = pagado).
DROP PROCEDURE IF EXISTS `sp_sync_rental_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_rental_payment_status`(IN p_rental_id INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_cost DECIMAL(10,2) DEFAULT 0;
    DECLARE v_paid_amount DECIMAL(10,2) DEFAULT 0;
    DECLARE v_total_rows INT DEFAULT 0;

    IF p_rental_id IS NOT NULL AND NOT (COALESCE(@rental_busy_id, 0) = p_rental_id) THEN
        SELECT COALESCE(cost, 0) INTO v_cost FROM office_rentals WHERE id = p_rental_id;
        SELECT COUNT(*), COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0)
          INTO v_total_rows, v_paid_amount
          FROM transactions WHERE rental_id = p_rental_id;
        UPDATE office_rentals
           SET is_paid = IF(v_total_rows > 0 AND v_paid_amount >= v_cost, 1, 0)
         WHERE id = p_rental_id;
    END IF;
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_office_rental_before_insert`;
DELIMITER //
CREATE TRIGGER `trg_office_rental_before_insert` BEFORE INSERT ON `office_rentals`
FOR EACH ROW
BEGIN
    SET NEW.is_paid = IF(COALESCE(NEW.cost, 0) = 0, 1, 0);
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_office_rental_insert`;
DELIMITER //
CREATE TRIGGER `trg_office_rental_insert` AFTER INSERT ON `office_rentals`
FOR EACH ROW
BEGIN
    SET @rental_busy_id = NEW.id;
    INSERT INTO transactions (type, amount, description, doctor_id, status, method, is_withdrawal,
                              related_user_id, transaction_date, rental_id)
    VALUES ('income_rental', NEW.cost, CONCAT('Alquiler de Consultorio (Reserva): ', NEW.rental_date), NEW.doctor_id,
            CASE WHEN NEW.cost = 0 THEN 'paid' ELSE 'pending' END,
            CASE WHEN NEW.cost = 0 THEN 'bonified' ELSE 'on_account' END,
            0, (SELECT user_id FROM doctors WHERE id = NEW.doctor_id), NOW(), NEW.id);
    SET @rental_busy_id = NULL;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
