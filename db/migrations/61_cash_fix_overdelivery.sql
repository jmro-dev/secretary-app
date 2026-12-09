-- Migration 61: entregas que se ajustan solas, cobros registrados tarde con su fecha y precio del día.
-- Origen: limpieza 2026-12-09. Requiere: 46 (caja) y 53 (precios). Rollback: 61_cash_fix_overdelivery_rollback.sql
--
-- Problema: la caja de un médico es "cobrado - entregado". Si después de entregar un día se anula un
-- cobro de ese día (o se le baja el monto, se le cambia el medio o la fecha), la base queda con más
-- entregado que cobrado y ese "entregado de más" se descuenta de lo que hay que entregar HOY: la app pide
-- entregar menos de lo que hay en la caja. En diciembre de 2026 eran $734.400.
--
-- Regla: lo que se entregó de un cobro que después se anula o se baja no era plata real; la entrega se
-- baja en eso mismo, empezando por la primera entrega desde la fecha del cobro (la que lo incluyó). Una
-- entrega que queda en cero se anula con el motivo. Solo baja hasta lo que se entregó de más, nunca más
-- que el cobro cambiado. Si el día todavía no se entregó, no hace nada.
--   1. fn_cash_overdelivered(médico, medio) y sp_cash_fix_overdelivery(médico, medio, desde, tope,
--      entregado_de_más_antes, nota, OUT ajustado): solo ajusta lo que agregó el cambio.
--   2. sp_void_transaction: igual que antes y, si anuló un ingreso cobrado, ajusta. Devuelve además
--      cash_adjusted.
--   3. sp_update_transaction(id, monto, descripción, medio, estado, fecha): la edición de un movimiento
--      desde Finanzas (NULL = no cambia), con el mismo ajuste y el estado de pago recalculado.
-- Cobros registrados tarde (se olvidó registrarlos el día que se cobraron) y precio del día:
--   4. trg_doctors_price_history: cada cambio de precio de un médico queda en price_changes con su fecha.
--   5. fn_doctor_price_at(médico, campo, día, actual): el precio que regía ese día.
--   6. sp_price_split usa ese precio: el cobro de un turno pasado que se genera tarde sale al precio de
--      su día, no al de hoy (los turnos de hoy y futuros, al precio actual, como antes).
--   7. sp_pay_appointment_debt_on(..., fecha): cobrar con la fecha real del cobro (hoy o un día pasado).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- Lo entregado de más de un médico y medio: entregado - (cobrado hasta la última entrega). <= 0 = bien.
DROP FUNCTION IF EXISTS `fn_cash_overdelivered`;
DELIMITER //
CREATE FUNCTION `fn_cash_overdelivered`(p_doctor_id INT, p_channel VARCHAR(20)) RETURNS DECIMAL(12,2)
    READS SQL DATA
BEGIN
    DECLARE v_last DATETIME;
    DECLARE v_delivered DECIMAL(12,2) DEFAULT 0;
    DECLARE v_net DECIMAL(12,2) DEFAULT 0;
    IF p_doctor_id IS NULL OR p_channel IS NULL OR p_channel IN ('none', 'other') THEN
        RETURN 0;
    END IF;
    SELECT MAX(transaction_date), COALESCE(SUM(amount), 0) INTO v_last, v_delivered
      FROM transactions
     WHERE status = 'paid' AND (COALESCE(is_withdrawal, 0) = 1 OR type = 'withdrawal')
       AND doctor_id = p_doctor_id AND fn_payment_channel(method) = p_channel;
    IF v_last IS NULL THEN
        RETURN 0;
    END IF;
    SELECT COALESCE(SUM(fn_cash_delta(type, is_withdrawal, status, amount, method)), 0) INTO v_net
      FROM transactions
     WHERE status = 'paid' AND NOT (COALESCE(is_withdrawal, 0) = 1 OR type = 'withdrawal')
       AND doctor_id = p_doctor_id AND fn_payment_channel(method) = p_channel
       AND transaction_date <= v_last;
    RETURN v_delivered - v_net;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_cash_fix_overdelivery`;
DELIMITER //
CREATE PROCEDURE `sp_cash_fix_overdelivery`(
    IN p_doctor_id INT,
    IN p_channel VARCHAR(20),
    IN p_from DATETIME,
    IN p_max DECIMAL(12,2),
    IN p_before DECIMAL(12,2),
    IN p_note VARCHAR(150),
    OUT p_fixed DECIMAL(12,2)
)
    MODIFIES SQL DATA
proc: BEGIN
    DECLARE v_lock INT DEFAULT 0;
    DECLARE v_left DECIMAL(12,2) DEFAULT 0;
    DECLARE v_id INT;
    DECLARE v_amt DECIMAL(12,2);
    DECLARE v_note VARCHAR(200);

    SET p_fixed = 0;
    IF p_doctor_id IS NULL OR p_channel IS NULL OR p_channel IN ('none', 'other') OR COALESCE(p_max, 0) <= 0.01 THEN
        LEAVE proc;
    END IF;
    -- Mismo bloqueo que sp_deliver_cash y sp_close_cash_until: un médico a la vez.
    SELECT COUNT(*) INTO v_lock FROM (SELECT id FROM doctors WHERE id = p_doctor_id FOR UPDATE) locked;

    -- Solo lo que agregó este cambio: entregado de más ahora menos lo que ya había antes (p_before).
    SET v_left = LEAST(p_max, fn_cash_overdelivered(p_doctor_id, p_channel) - GREATEST(COALESCE(p_before, 0), 0));
    SET v_note = LEFT(CONCAT('[ajuste de caja ', DATE_FORMAT(fn_local_now(), '%d/%m/%Y'), ': ', COALESCE(p_note, ''), ']'), 200);

    WHILE v_left > 0.01 DO
        SET v_id = (SELECT id FROM transactions
                     WHERE status = 'paid' AND (COALESCE(is_withdrawal, 0) = 1 OR type = 'withdrawal')
                       AND doctor_id = p_doctor_id AND fn_payment_channel(method) = p_channel
                       AND transaction_date >= COALESCE(p_from, '1000-01-01')
                     ORDER BY transaction_date, id LIMIT 1);
        IF v_id IS NULL THEN
            SET v_id = (SELECT id FROM transactions
                         WHERE status = 'paid' AND (COALESCE(is_withdrawal, 0) = 1 OR type = 'withdrawal')
                           AND doctor_id = p_doctor_id AND fn_payment_channel(method) = p_channel
                         ORDER BY transaction_date DESC, id DESC LIMIT 1);
        END IF;
        IF v_id IS NULL THEN
            SET v_left = 0;
        ELSE
            SET v_amt = (SELECT amount FROM transactions WHERE id = v_id);
            IF v_amt <= v_left + 0.01 THEN
                UPDATE transactions
                   SET status = 'void',
                       description = LEFT(CONCAT(COALESCE(description, ''), ' ', v_note, ' [ANULADA: queda en cero]'), 255)
                 WHERE id = v_id;
                SET p_fixed = p_fixed + v_amt;
                SET v_left = v_left - v_amt;
            ELSE
                UPDATE transactions
                   SET amount = v_amt - v_left,
                       description = LEFT(CONCAT(COALESCE(description, ''), ' ', v_note, ' [era ', v_amt, ']'), 255)
                 WHERE id = v_id;
                SET p_fixed = p_fixed + v_left;
                SET v_left = 0;
            END IF;
        END IF;
    END WHILE;
END //
DELIMITER ;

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
    DECLARE v_type VARCHAR(50);
    DECLARE v_withdrawal TINYINT;
    DECLARE v_doctor INT;
    DECLARE v_method VARCHAR(50);
    DECLARE v_date DATETIME;
    DECLARE v_amount DECIMAL(12,2);
    DECLARE v_fixed DECIMAL(12,2) DEFAULT 0;
    DECLARE v_before DECIMAL(12,2) DEFAULT 0;

    IF COALESCE(TRIM(p_reason), '') = '' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Indicá el motivo de la anulación.';
    END IF;
    SELECT COUNT(*), MAX(status), MAX(appointment_id), MAX(request_id), MAX(rental_id),
           MAX(type), MAX(COALESCE(is_withdrawal, 0)), MAX(doctor_id), MAX(method), MAX(transaction_date), MAX(amount)
      INTO v_found, v_status, v_appt, v_req, v_rental, v_type, v_withdrawal, v_doctor, v_method, v_date, v_amount
      FROM transactions WHERE id = p_transaction_id FOR UPDATE;
    IF v_found = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción no existe.';
    END IF;
    IF v_status = 'void' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción ya está anulada.';
    END IF;
    SET v_before = fn_cash_overdelivered(v_doctor, fn_payment_channel(v_method));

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

    -- Si era un ingreso cobrado de un día ya entregado, la entrega baja en lo mismo.
    IF v_status = 'paid' AND v_withdrawal = 0 AND v_type LIKE 'income%' THEN
        CALL sp_cash_fix_overdelivery(v_doctor, fn_payment_channel(v_method), v_date, v_amount, v_before,
                                      CONCAT('se anuló el cobro #', p_transaction_id, ' ya entregado'), v_fixed);
    END IF;

    SELECT p_transaction_id AS transaction_id, v_status AS previous_status, v_fixed AS cash_adjusted;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_update_transaction`;
DELIMITER //
CREATE PROCEDURE `sp_update_transaction`(
    IN p_transaction_id INT,
    IN p_amount DECIMAL(12,2),
    IN p_description VARCHAR(255),
    IN p_method VARCHAR(50),
    IN p_status VARCHAR(20),
    IN p_date DATETIME
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_found INT DEFAULT 0;
    DECLARE v_status VARCHAR(50);
    DECLARE v_appt INT;
    DECLARE v_req INT;
    DECLARE v_rental INT;
    DECLARE v_type VARCHAR(50);
    DECLARE v_withdrawal TINYINT;
    DECLARE v_doctor INT;
    DECLARE v_method VARCHAR(50);
    DECLARE v_date DATETIME;
    DECLARE v_amount DECIMAL(12,2);
    DECLARE v_fixed DECIMAL(12,2) DEFAULT 0;
    DECLARE v_before DECIMAL(12,2) DEFAULT 0;

    SELECT COUNT(*), MAX(status), MAX(appointment_id), MAX(request_id), MAX(rental_id),
           MAX(type), MAX(COALESCE(is_withdrawal, 0)), MAX(doctor_id), MAX(method), MAX(transaction_date), MAX(amount)
      INTO v_found, v_status, v_appt, v_req, v_rental, v_type, v_withdrawal, v_doctor, v_method, v_date, v_amount
      FROM transactions WHERE id = p_transaction_id FOR UPDATE;
    IF v_found = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción no existe.';
    END IF;
    IF p_amount IS NOT NULL AND p_amount < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto no puede ser negativo.';
    END IF;
    SET v_before = fn_cash_overdelivered(v_doctor, fn_payment_channel(v_method));

    UPDATE transactions
       SET amount = COALESCE(p_amount, amount),
           description = COALESCE(p_description, description),
           method = COALESCE(p_method, method),
           status = COALESCE(p_status, status),
           transaction_date = COALESCE(p_date, transaction_date)
     WHERE id = p_transaction_id;

    IF v_appt IS NOT NULL THEN CALL sp_sync_appointment_payment_status(v_appt); END IF;
    IF v_req IS NOT NULL THEN CALL sp_sync_request_payment_status(v_req); END IF;
    IF v_rental IS NOT NULL THEN CALL sp_sync_rental_payment_status(v_rental); END IF;

    -- Si era un ingreso cobrado y el cambio dejó entregado de más en su día (monto menor, anulado,
    -- otro medio, otra fecha), la entrega baja en eso. Solo mira el médico y medio de antes.
    IF v_status = 'paid' AND v_withdrawal = 0 AND v_type LIKE 'income%' THEN
        CALL sp_cash_fix_overdelivery(v_doctor, fn_payment_channel(v_method), v_date, v_amount, v_before,
                                      CONCAT('se cambió el cobro #', p_transaction_id, ' ya entregado'), v_fixed);
    END IF;

    SELECT p_transaction_id AS transaction_id, v_fixed AS cash_adjusted;
END //
DELIMITER ;


-- ---- 4. Historial de precios de los médicos ----------------------------------------------------------
-- Cada cambio de un precio en doctors (Configuración de doctores o aumentos) queda en price_changes con
-- la fecha. Antes solo lo guardaban los aumentos por lote; los cambios a mano se perdían.
DROP TRIGGER IF EXISTS `trg_doctors_price_history`;
DELIMITER //
CREATE TRIGGER `trg_doctors_price_history` AFTER UPDATE ON `doctors` FOR EACH ROW
BEGIN
    DECLARE v_batch CHAR(36) DEFAULT UUID();
    IF NOT (OLD.consultation_price <=> NEW.consultation_price) THEN
        INSERT INTO price_changes (batch_id, changed_at, scope, target_id, field, old_value, new_value, source, status)
        VALUES (v_batch, fn_local_now(), 'doctors', NEW.id, 'consultation_price', COALESCE(OLD.consultation_price, 0), COALESCE(NEW.consultation_price, 0), 'manual', 'accepted');
    END IF;
    IF NOT (OLD.virtual_consultation_price <=> NEW.virtual_consultation_price) THEN
        INSERT INTO price_changes (batch_id, changed_at, scope, target_id, field, old_value, new_value, source, status)
        VALUES (v_batch, fn_local_now(), 'doctors', NEW.id, 'virtual_consultation_price', COALESCE(OLD.virtual_consultation_price, 0), COALESCE(NEW.virtual_consultation_price, 0), 'manual', 'accepted');
    END IF;
    IF NOT (OLD.prescription_price <=> NEW.prescription_price) THEN
        INSERT INTO price_changes (batch_id, changed_at, scope, target_id, field, old_value, new_value, source, status)
        VALUES (v_batch, fn_local_now(), 'doctors', NEW.id, 'prescription_price', COALESCE(OLD.prescription_price, 0), COALESCE(NEW.prescription_price, 0), 'manual', 'accepted');
    END IF;
    IF NOT (OLD.medical_license_price <=> NEW.medical_license_price) THEN
        INSERT INTO price_changes (batch_id, changed_at, scope, target_id, field, old_value, new_value, source, status)
        VALUES (v_batch, fn_local_now(), 'doctors', NEW.id, 'medical_license_price', COALESCE(OLD.medical_license_price, 0), COALESCE(NEW.medical_license_price, 0), 'manual', 'accepted');
    END IF;
    IF NOT (OLD.certificate_price <=> NEW.certificate_price) THEN
        INSERT INTO price_changes (batch_id, changed_at, scope, target_id, field, old_value, new_value, source, status)
        VALUES (v_batch, fn_local_now(), 'doctors', NEW.id, 'certificate_price', COALESCE(OLD.certificate_price, 0), COALESCE(NEW.certificate_price, 0), 'manual', 'accepted');
    END IF;
END //
DELIMITER ;

-- ---- 5. Precio de un médico un día dado ----------------------------------------------------------------
-- Hoy o futuro: el precio actual (p_current). Un día pasado: el valor anterior del primer cambio hecho
-- después de ese día; si no hubo cambios desde entonces, el actual. Un cambio hecho el día D rige desde D.
DROP FUNCTION IF EXISTS `fn_doctor_price_at`;
DELIMITER //
CREATE FUNCTION `fn_doctor_price_at`(
    p_doctor_id INT, p_field VARCHAR(40), p_date DATE, p_current DECIMAL(10,2)
) RETURNS DECIMAL(10,2)
    READS SQL DATA
BEGIN
    DECLARE v_old DECIMAL(10,2);
    IF p_date IS NULL OR p_date >= fn_local_today() THEN
        RETURN p_current;
    END IF;
    SET v_old = (SELECT old_value FROM price_changes
                  WHERE scope = 'doctors' AND target_id = p_doctor_id AND field = p_field
                    AND changed_at >= p_date + INTERVAL 1 DAY
                  ORDER BY changed_at, id LIMIT 1);
    RETURN COALESCE(v_old, p_current);
END //
DELIMITER ;

-- ---- 6. sp_price_split: igual que en la 53, pero con el precio del médico del día de la atención -----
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
    -- Migración 61: el precio que regía el día de la atención (historial price_changes).
    SET v_doctor_price = COALESCE(fn_doctor_price_at(p_doctor_id, CONCAT(p_service, '_price'), p_date, v_doctor_price), 0);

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


-- ---- 7. Cobro de turno con la fecha real del cobro --------------------------------------------------
-- sp_pay_appointment_debt_on(turno, monto, medio, prefijo, fecha): igual que sp_pay_appointment_debt
-- (migración 53) con la fecha en que se cobró de verdad. sp_pay_appointment_debt queda como antes (hoy).
DROP PROCEDURE IF EXISTS `sp_pay_appointment_debt_on`;
DELIMITER //
CREATE PROCEDURE `sp_pay_appointment_debt_on`(
    IN p_appointment_id INT,
    IN p_amount DECIMAL(10,2),
    IN p_method VARCHAR(50),
    IN p_description_prefix VARCHAR(100),
    IN p_paid_on DATE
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
    DECLARE v_paid_at DATETIME;
    DECLARE v_appt_at DATETIME;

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

    -- Fecha real del cobro (migración 61): NULL u hoy = ahora. Un día anterior = cobro registrado tarde
    -- (se olvidó): queda en ese día, a la hora del turno si es el mismo día. Nunca futuro ni de hace más
    -- de 120 días. Si ese día ya se entregó, la caja lo muestra como pendiente de entregar de ese día.
    SELECT appointment_date INTO v_appt_at FROM appointments WHERE id = p_appointment_id;
    IF p_paid_on IS NOT NULL AND p_paid_on > DATE(v_local_now) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha del cobro no puede ser futura.';
    END IF;
    IF p_paid_on IS NOT NULL AND p_paid_on < DATE(v_local_now) - INTERVAL 120 DAY THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha del cobro es de hace más de 120 días.';
    END IF;
    IF p_paid_on IS NULL OR p_paid_on = DATE(v_local_now) THEN
        SET v_paid_at = v_local_now;
    ELSE
        SET v_paid_at = IF(DATE(v_appt_at) = p_paid_on, v_appt_at, TIMESTAMP(p_paid_on, '12:00:00'));
    END IF;

    SET v_prefix = COALESCE(NULLIF(TRIM(p_description_prefix), ''), 'Pago del turno');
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
            -- El resto queda pendiente con los mismos datos (fecha original, sin institución)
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

    CALL sp_sync_appointment_payment_status(p_appointment_id);

    SELECT p_amount - v_remaining AS paid, fn_appointment_patient_pending(p_appointment_id) AS pending_after;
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
    CALL sp_pay_appointment_debt_on(p_appointment_id, p_amount, p_method, p_description_prefix, NULL);
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
