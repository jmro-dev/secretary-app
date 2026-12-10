-- Rollback de la migración 63: sp_pay_request_debt vuelve a la versión de la 59 (cobra con fecha de hoy),
-- se quitan sp_pay_request_debt_on, fn_request_day y el trigger de alquileres, y la FK de alquileres
-- vuelve a CASCADE. Revertir ANTES el PR que usa sp_pay_request_debt_on y fn_request_day.
-- Los cobros ya registrados con fecha anterior quedan como están.
SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

ALTER TABLE `transactions` DROP FOREIGN KEY `fk_transaction_rental`;
ALTER TABLE `transactions` ADD CONSTRAINT `fk_transaction_rental`
    FOREIGN KEY (`rental_id`) REFERENCES `office_rentals` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT;
DROP TRIGGER IF EXISTS `trg_office_rentals_keep_paid`;
DROP TRIGGER IF EXISTS `trg_office_rental_before_insert`;
DROP PROCEDURE IF EXISTS `sp_pay_request_debt_on`;

-- Alta de alquiler y sync como en el esquema base (vuelve el error 1442 al crear un alquiler).
DROP PROCEDURE IF EXISTS `sp_sync_rental_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_rental_payment_status`(IN p_rental_id INT)
BEGIN
    DECLARE v_cost DECIMAL(10,2) DEFAULT 0;
    DECLARE v_paid_amount DECIMAL(10,2) DEFAULT 0;
    DECLARE v_total_rows INT DEFAULT 0;
    DECLARE v_is_paid TINYINT DEFAULT 0;
    SELECT COALESCE(cost, 0) INTO v_cost FROM office_rentals WHERE id = p_rental_id;
    SELECT COUNT(*), COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0)
      INTO v_total_rows, v_paid_amount
      FROM transactions WHERE rental_id = p_rental_id;
    IF v_total_rows > 0 AND v_paid_amount >= v_cost THEN
        SET v_is_paid = 1;
    ELSE
        SET v_is_paid = 0;
    END IF;
    UPDATE office_rentals SET is_paid = v_is_paid WHERE id = p_rental_id;
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_office_rental_insert`;
DELIMITER //
CREATE TRIGGER `trg_office_rental_insert` AFTER INSERT ON `office_rentals`
FOR EACH ROW
BEGIN
    INSERT INTO transactions (type, amount, description, doctor_id, status, method, is_withdrawal,
                              related_user_id, transaction_date, rental_id)
    VALUES ('income_rental', NEW.cost, CONCAT('Alquiler de Consultorio (Reserva): ', NEW.rental_date), NEW.doctor_id,
            CASE WHEN NEW.cost = 0 THEN 'paid' ELSE 'pending' END,
            CASE WHEN NEW.cost = 0 THEN 'bonified' ELSE 'on_account' END,
            0, (SELECT user_id FROM doctors WHERE id = NEW.doctor_id), NOW(), NEW.id);
END //
DELIMITER ;
DROP FUNCTION IF EXISTS `fn_request_day`;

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
