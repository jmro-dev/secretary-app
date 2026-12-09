-- Rollback de la migración 61: sp_void_transaction vuelve a la versión de la 46 (sin ajustar entregas)
-- sp_price_split y sp_pay_appointment_debt vuelven a la 53; se quitan sp_update_transaction,
-- sp_cash_fix_overdelivery, sp_pay_appointment_debt_on, fn_doctor_price_at y el trigger de historial
-- (lo ya guardado en price_changes queda). Revertir ANTES el PR que usa
-- sp_update_transaction (la edición de movimientos de Finanzas). Los ajustes ya hechos quedan.
SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';
DROP PROCEDURE IF EXISTS `sp_update_transaction`;
DROP PROCEDURE IF EXISTS `sp_cash_fix_overdelivery`;
DROP FUNCTION IF EXISTS `fn_cash_overdelivered`;
DROP PROCEDURE IF EXISTS `sp_pay_appointment_debt_on`;
DROP TRIGGER IF EXISTS `trg_doctors_price_history`;
DROP PROCEDURE IF EXISTS `sp_void_transaction`;
DELIMITER //
CREATE PROCEDURE `sp_void_transaction`(
    IN p_transaction_id INT,
    IN p_reason VARCHAR(150),
    IN p_user_label VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_status VARCHAR(50);
    DECLARE v_appt INT;
    DECLARE v_req INT;
    DECLARE v_rental INT;
    DECLARE v_found INT DEFAULT 0;

    IF COALESCE(TRIM(p_reason), '') = '' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Indicá el motivo de la anulación.';
    END IF;
    SELECT COUNT(*), MAX(status), MAX(appointment_id), MAX(request_id), MAX(rental_id)
      INTO v_found, v_status, v_appt, v_req, v_rental
      FROM transactions WHERE id = p_transaction_id FOR UPDATE;
    IF v_found = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción no existe.';
    END IF;
    IF v_status = 'void' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción ya está anulada.';
    END IF;

    UPDATE transactions
       SET status = 'void',
           description = LEFT(CONCAT(COALESCE(description, ''), ' [ANULADA ',
                                     DATE_FORMAT(fn_local_now(), '%d/%m/%Y'),
                                     IF(COALESCE(TRIM(p_user_label), '') = '', '', CONCAT(' por ', TRIM(p_user_label))),
                                     ': ', TRIM(p_reason), ']'), 255)
     WHERE id = p_transaction_id;

    IF v_appt IS NOT NULL THEN CALL sp_sync_appointment_payment_status(v_appt); END IF;
    IF v_req IS NOT NULL THEN CALL sp_sync_request_payment_status(v_req); END IF;
    IF v_rental IS NOT NULL THEN CALL sp_sync_rental_payment_status(v_rental); END IF;

    SELECT p_transaction_id AS transaction_id, v_status AS previous_status;
END //
DELIMITER ;

-- sp_price_split y sp_pay_appointment_debt como en la 53 (fn_doctor_price_at se quita después).
DROP PROCEDURE IF EXISTS `sp_price_split`;
DELIMITER //
CREATE PROCEDURE `sp_price_split`(
    IN p_patient_id INT,
    IN p_doctor_id INT,
    IN p_service VARCHAR(30),
    IN p_date DATE,
    IN p_use_coverage TINYINT,
    IN p_exclude_appointment_id INT,
    OUT p_price DECIMAL(10,2),
    OUT p_patient_share DECIMAL(10,2)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_doctor_price DECIMAL(10,2);
    DECLARE v_agreed DECIMAL(10,2);
    DECLARE v_remaining DECIMAL(10,2);
    DECLARE v_amount DECIMAL(10,2);
    DECLARE v_pct INT DEFAULT 0;
    DECLARE v_override DECIMAL(10,2);
    DECLARE v_n INT DEFAULT 0;
    DECLARE done INT DEFAULT FALSE;
    DECLARE c_id INT;
    DECLARE c_inst INT;
    DECLARE c_ins INT;
    DECLARE c_mode VARCHAR(10);
    DECLARE c_value DECIMAL(10,2);

    DECLARE cur CURSOR FOR
        SELECT coverage_id, institution_id, insurance_id, coverage_mode, coverage_value
          FROM tmp_coverages_apply ORDER BY priority, coverage_id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    IF p_service NOT IN ('consultation', 'virtual_consultation', 'prescription', 'medical_license', 'certificate') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Servicio desconocido.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM doctors WHERE id = p_doctor_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El médico no existe.';
    END IF;
    SELECT CASE p_service
             WHEN 'consultation' THEN consultation_price
             WHEN 'virtual_consultation' THEN virtual_consultation_price
             WHEN 'prescription' THEN prescription_price
             WHEN 'medical_license' THEN medical_license_price
             WHEN 'certificate' THEN certificate_price END
      INTO v_doctor_price
      FROM doctors WHERE id = p_doctor_id;
    SET v_doctor_price = COALESCE(v_doctor_price, 0);

    DROP TEMPORARY TABLE IF EXISTS tmp_price_split;
    CREATE TEMPORARY TABLE tmp_price_split (
        coverage_id INT NOT NULL, institution_id INT NULL, insurance_id INT NULL, amount DECIMAL(10,2) NOT NULL);
    DROP TEMPORARY TABLE IF EXISTS tmp_coverages_apply;
    CREATE TEMPORARY TABLE tmp_coverages_apply AS
    SELECT c.id AS coverage_id, c.institution_id, c.insurance_id, c.coverage_mode, c.coverage_value,
           c.agreed_price, c.priority
      FROM patient_coverages c
     WHERE COALESCE(p_use_coverage, 1) = 1
       AND c.patient_id = p_patient_id
       AND c.status = 'active'
       AND c.valid_from <= p_date
       AND (c.valid_until IS NULL OR c.valid_until >= p_date)
       AND (c.doctor_id IS NULL OR c.doctor_id = p_doctor_id)
       AND FIND_IN_SET(p_service COLLATE utf8mb4_general_ci, c.services) > 0  -- la columna es general_ci
       AND (c.max_appointments IS NULL OR p_service NOT IN ('consultation', 'virtual_consultation')
            OR fn_coverage_used(c.id, p_exclude_appointment_id) < c.max_appointments);

    SELECT COUNT(*) INTO v_n FROM tmp_coverages_apply;

    IF v_n = 0 THEN
        -- Sin cobertura: precio del médico con el ajuste particular del paciente (como priceCalculator.js)
        SET p_price = v_doctor_price;
        SELECT COALESCE(tariff_percent, 0), tariff_override INTO v_pct, v_override
          FROM patients WHERE id = p_patient_id;
        IF COALESCE(v_override, 0) > 0 AND p_service = 'consultation' THEN
            SET p_patient_share = v_override;
        ELSE
            SET p_patient_share = GREATEST(ROUND(v_doctor_price + v_doctor_price * COALESCE(v_pct, 0) / 100, 2), 0);
        END IF;
    ELSE
        SELECT agreed_price INTO v_agreed FROM tmp_coverages_apply
         WHERE agreed_price IS NOT NULL ORDER BY priority, coverage_id LIMIT 1;
        SET p_price = COALESCE(v_agreed, v_doctor_price);
        SET v_remaining = p_price;

        SET done = FALSE;
        OPEN cur;
        cov_loop: LOOP
            FETCH cur INTO c_id, c_inst, c_ins, c_mode, c_value;
            IF done OR v_remaining <= 0 THEN LEAVE cov_loop; END IF;
            SET v_amount = CASE c_mode
                             WHEN 'total' THEN v_remaining
                             WHEN 'fixed' THEN c_value
                             WHEN 'percent' THEN ROUND(p_price * c_value / 100, 2) END;
            SET v_amount = LEAST(GREATEST(COALESCE(v_amount, 0), 0), v_remaining);
            IF v_amount > 0 THEN
                INSERT INTO tmp_price_split VALUES (c_id, c_inst, c_ins, v_amount);
                SET v_remaining = v_remaining - v_amount;
            END IF;
        END LOOP;
        CLOSE cur;
        SET p_patient_share = v_remaining;
    END IF;
    DROP TEMPORARY TABLE IF EXISTS tmp_coverages_apply;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_pay_appointment_debt`;
DELIMITER //
CREATE PROCEDURE `sp_pay_appointment_debt`(
    IN p_appointment_id INT,
    IN p_amount DECIMAL(10,2),
    IN p_method VARCHAR(50),
    IN p_description_prefix VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_exists INT DEFAULT 0;
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    DECLARE v_remaining DECIMAL(10,2);
    DECLARE v_prefix VARCHAR(100);
    DECLARE v_msg VARCHAR(255);
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_id INT;
    DECLARE v_amount DECIMAL(10,2);
    DECLARE v_desc VARCHAR(255);

    DECLARE cur_debts CURSOR FOR
        SELECT id, amount, description
          FROM transactions
         WHERE appointment_id = p_appointment_id
           AND status = 'pending'
           AND institution_id IS NULL AND coverage_id IS NULL
           AND COALESCE(is_withdrawal, 0) = 0
         ORDER BY transaction_date ASC, id ASC
           FOR UPDATE;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    SELECT COUNT(*) INTO v_exists FROM appointments WHERE id = p_appointment_id;
    IF v_exists = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El turno no existe.';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto a pagar tiene que ser mayor a cero.';
    END IF;
    IF p_method IS NULL OR TRIM(p_method) = '' OR p_method IN ('on_account', 'bonified') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí un medio de pago válido.';
    END IF;

    SET v_pending = fn_appointment_patient_pending(p_appointment_id);
    IF v_pending <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El paciente no debe nada de este turno.';
    END IF;
    IF p_amount > v_pending THEN
        SET v_msg = CONCAT('El monto ($', FORMAT(p_amount, 2, 'es_AR'), ') supera lo que debe el paciente ($',
                           FORMAT(v_pending, 2, 'es_AR'), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    SET v_prefix = COALESCE(NULLIF(TRIM(p_description_prefix), ''), 'Pago del turno');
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
            -- El resto queda pendiente con los mismos datos (fecha original, sin institución)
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

    CALL sp_sync_appointment_payment_status(p_appointment_id);

    SELECT p_amount - v_remaining AS paid, fn_appointment_patient_pending(p_appointment_id) AS pending_after;
END //
DELIMITER ;

DROP FUNCTION IF EXISTS `fn_doctor_price_at`;

SET sql_mode = @saved_sql_mode;
