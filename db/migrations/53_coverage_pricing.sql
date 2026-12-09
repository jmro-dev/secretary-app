-- Migration 53: el precio y su reparto entre pagadores y paciente, en la base (parte 2 de 4).
-- Origen: revisión de precios 2026-12-08. Requiere: 52 (patient_coverages, transactions.coverage_id),
--         41, 45 y 46. Rollback: 53_coverage_pricing_rollback.sql
--
-- 1. Regla "de quién es un cobro del turno": antes, sin institution_id = del paciente. Ahora un cobro
--    es del PAGADOR si tiene institution_id o coverage_id (una obra social no es institución).
--    Se redefinen con ese único cambio: fn_appointment_patient_pending, sp_pay_appointment_debt,
--    fn_appointment_institution_pending, v_debts (+ columna coverage_id), v_appointment_details.
--    sp_pay_institution_debt: el pendiente que queda de un pago parcial conserva su coverage_id.
-- 2. Objetos nuevos:
--    fn_coverage_used(cobertura, turno a excluir): turnos usados (los anulados no cuentan).
--    fn_coverage_balance(cobertura): saldo a favor (pagado por el pagador y sin imputar).
--    sp_price_split: reparto precio / pagadores / paciente (tabla temporal tmp_price_split).
--      Sin cobertura: precio del médico con el ajuste particular del paciente, igual que
--      priceCalculator.js. Con cobertura, el ajuste particular no se aplica: manda la cobertura.
--    sp_quote_price: el reparto como filas, para mostrar.
--    sp_generate_appointment_debt(turno, usar cobertura): crea las deudas del turno.
--    sp_coverage_payment(cobertura, monto, medio): pago del pagador por ese paciente (adelantado o no).
--    sp_apply_coverage_balance(cobertura): imputa el saldo a favor a las deudas de esa cobertura sin
--      crear plata nueva (la plata entró a la caja el día que llegó).
--    sp_annul_appointment_coverage(turno): turno cancelado o ausente; la parte del pagador se anula
--      (pendiente se borra, lo pagado vuelve al saldo). Lo llama la API al cancelar: no puede ser un
--      trigger porque los triggers de transactions actualizan appointments.
-- Ninguno abre ni cierra transacción. No modifica datos. La app empieza a usarlos en la parte 3.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ================================================================ 1. de quién es un cobro
DROP FUNCTION IF EXISTS `fn_appointment_patient_pending`;
DELIMITER //
CREATE FUNCTION `fn_appointment_patient_pending`(
    p_appointment_id INT
) RETURNS DECIMAL(10,2)
    READS SQL DATA
BEGIN
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    SELECT COALESCE(SUM(amount), 0) INTO v_pending
      FROM transactions
     WHERE appointment_id = p_appointment_id
       AND status = 'pending'
       AND institution_id IS NULL AND coverage_id IS NULL
       AND COALESCE(is_withdrawal, 0) = 0;
    RETURN v_pending;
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

DROP FUNCTION IF EXISTS `fn_appointment_institution_pending`;
DELIMITER //
CREATE FUNCTION `fn_appointment_institution_pending`(
    p_appointment_id INT
) RETURNS DECIMAL(10,2)
    READS SQL DATA
BEGIN
    DECLARE v_pending DECIMAL(10,2) DEFAULT 0;
    SELECT COALESCE(SUM(amount), 0) INTO v_pending
      FROM transactions
     WHERE appointment_id = p_appointment_id
       AND status = 'pending'
       AND (institution_id IS NOT NULL OR coverage_id IS NOT NULL)
       AND COALESCE(is_withdrawal, 0) = 0;
    RETURN v_pending;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_pay_institution_debt`;
DELIMITER //
CREATE PROCEDURE `sp_pay_institution_debt`(
    IN p_institution_id INT,
    IN p_amount DECIMAL(10,2),
    IN p_method VARCHAR(50),
    IN p_transaction_ids VARCHAR(4000)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_exists INT DEFAULT 0;
    DECLARE v_ids VARCHAR(4000);
    DECLARE v_remaining DECIMAL(10,2);
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_id INT;
    DECLARE v_amount DECIMAL(10,2);
    DECLARE v_desc VARCHAR(255);
    DECLARE v_appt_id INT;
    DECLARE v_req_id INT;
    DECLARE v_found INT DEFAULT 0;

    DECLARE cur_debts CURSOR FOR
        SELECT id, amount, description, appointment_id, request_id
          FROM transactions
         WHERE institution_id = p_institution_id
           AND status = 'pending'
           AND amount > 0
           AND COALESCE(is_withdrawal, 0) = 0
           AND (v_ids IS NULL OR FIND_IN_SET(id, v_ids) > 0)
         ORDER BY transaction_date ASC, id ASC
           FOR UPDATE;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    SELECT COUNT(*) INTO v_exists FROM institutions WHERE id = p_institution_id;
    IF v_exists = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La institución no existe.';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto a pagar tiene que ser mayor a cero.';
    END IF;
    IF p_method IS NULL OR TRIM(p_method) = '' OR p_method IN ('on_account', 'bonified') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí un medio de pago válido.';
    END IF;

    SET v_ids = NULLIF(REPLACE(TRIM(COALESCE(p_transaction_ids, '')), ' ', ''), '');
    IF v_ids IS NOT NULL THEN
        SELECT COUNT(*) INTO v_found FROM transactions
         WHERE institution_id = p_institution_id AND status = 'pending' AND amount > 0
           AND COALESCE(is_withdrawal, 0) = 0 AND FIND_IN_SET(id, v_ids) > 0;
        IF v_found = 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los cobros elegidos ya no están pendientes. Actualizá la pantalla.';
        END IF;
    END IF;
    SET v_remaining = p_amount;

    OPEN cur_debts;
    read_loop: LOOP
        FETCH cur_debts INTO v_id, v_amount, v_desc, v_appt_id, v_req_id;
        IF done OR v_remaining <= 0 THEN
            LEAVE read_loop;
        END IF;

        IF v_remaining >= v_amount THEN
            UPDATE transactions
               SET status = 'paid', method = p_method, transaction_date = v_local_now,
                   description = LEFT(CONCAT(COALESCE(v_desc, ''), ' - Paid by Inst'), 255)
             WHERE id = v_id;
            SET v_remaining = v_remaining - v_amount;
        ELSE
            INSERT INTO transactions (type, amount, description, transaction_date, related_user_id, doctor_id,
                                      method, status, request_id, appointment_id, institution_id, coverage_id)
            SELECT type, v_amount - v_remaining, description, transaction_date, related_user_id, doctor_id,
                   'on_account', 'pending', request_id, appointment_id, institution_id, coverage_id
              FROM transactions WHERE id = v_id;

            UPDATE transactions
               SET status = 'paid', amount = v_remaining, method = p_method, transaction_date = v_local_now,
                   description = LEFT(CONCAT(COALESCE(v_desc, ''), ' - Paid Part by Inst'), 255)
             WHERE id = v_id;
            SET v_remaining = 0;
        END IF;

        -- Los triggers de transactions también lo hacen; acá no depende de ellos.
        IF v_appt_id IS NOT NULL THEN CALL sp_sync_appointment_payment_status(v_appt_id); END IF;
        IF v_req_id IS NOT NULL THEN CALL sp_sync_request_payment_status(v_req_id); END IF;
    END LOOP;
    CLOSE cur_debts;

    IF v_remaining > 0 THEN
        INSERT INTO transactions (type, amount, description, transaction_date, institution_id, doctor_id, method, status)
        VALUES ('income_institution', v_remaining, 'Pago Adelantado / Crédito Institución', v_local_now,
                p_institution_id, NULL, p_method, 'paid');
    END IF;

    SELECT p_amount - v_remaining AS paid, v_remaining AS advance;
END //
DELIMITER ;

CREATE OR REPLACE VIEW `v_debts` AS
SELECT t.id AS transaction_id,
       t.amount,
       t.transaction_date,
       t.doctor_id,
       CASE WHEN t.appointment_id IS NOT NULL AND (t.institution_id IS NOT NULL OR t.coverage_id IS NOT NULL) THEN 'appointment_institution'
            WHEN t.appointment_id IS NOT NULL THEN 'appointment_patient'
            WHEN t.request_id IS NOT NULL THEN 'request'
            WHEN t.rental_id IS NOT NULL THEN 'rental'
            WHEN t.institution_id IS NOT NULL OR t.coverage_id IS NOT NULL THEN 'institution'
            ELSE 'unlinked' END AS origin,
       fn_debt_state(t.appointment_id, t.request_id, t.rental_id) AS debt_state,
       t.appointment_id, t.request_id, t.rental_id, t.institution_id, t.coverage_id, t.related_user_id,
       p.id AS patient_id, p.full_name AS patient_name,
       a.appointment_date, a.status AS appointment_status,
       t.description
  FROM transactions t
  LEFT JOIN appointments a ON a.id = t.appointment_id
  LEFT JOIN patients p ON p.id = COALESCE(a.patient_id,
                                         (SELECT p2.id FROM patients p2 WHERE p2.user_id = t.related_user_id LIMIT 1))
 WHERE t.status = 'pending'
   AND COALESCE(t.is_withdrawal, 0) = 0;

CREATE OR REPLACE VIEW `v_appointment_details` AS select `a`.`id` AS `id`,`a`.`appointment_date` AS `appointment_date`,`a`.`reason` AS `reason`,`a`.`cancellation_reason` AS `cancellation_reason`,`a`.`status` AS `status`,`a`.`payment_status` AS `payment_status`,case when `a`.`bonified` = 1 then 1 when coalesce(`tx`.`pending_amount`,0) > 0 then 0 when `a`.`institution_id` is not null and coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) = 0 then 1 else `a`.`is_paid` end AS `is_paid`,`a`.`type` AS `type`,`a`.`is_out_of_hours` AS `is_out_of_hours`,`a`.`bonified` AS `bonified`,case when `a`.`bonified` = 1 then 0.00 when `a`.`institution_id` is not null then coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) else greatest(coalesce(`a`.`cost`,0),coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0)) end AS `cost`,greatest(coalesce(`a`.`cost`,0),coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) + coalesce(`tx`.`institution_paid_amount`,0) + coalesce(`tx`.`institution_pending_amount`,0),coalesce(`inst`.`base_price`,0)) AS `total_cost`,`a`.`google_event_id` AS `google_event_id`,`a`.`rescheduled_from_date` AS `rescheduled_from_date`,`a`.`duration` AS `duration`,`a`.`created_at` AS `created_at`,`a`.`confirmed_at` AS `confirmed_at`,`a`.`arrived_at` AS `arrived_at`,`a`.`completed_at` AS `completed_at`,`a`.`paid_at` AS `paid_at`,`a`.`patient_id` AS `patient_id`,`p`.`full_name` AS `patient_name`,`p`.`dni` AS `patient_dni`,`p`.`phone` AS `patient_phone`,`p`.`behavior_rating` AS `behavior_rating`,`a`.`doctor_id` AS `doctor_id`,`d`.`full_name` AS `doctor_name`,`d`.`afip_cuit` AS `doctor_cuit`,`a`.`institution_id` AS `institution_id`,`inst`.`name` AS `institution_name`,coalesce(`inst`.`base_price`,0) AS `institution_base_price`,coalesce(`tx`.`paid_amount`,0) AS `paid_amount`,coalesce(`tx`.`pending_amount`,0) AS `pending_amount`,coalesce(`tx`.`institution_paid_amount`,0) AS `institution_paid_amount`,coalesce(`tx`.`institution_pending_amount`,0) AS `institution_pending_amount`,`tx`.`payment_method` AS `payment_method`,`inv`.`invoice_number` AS `invoice_number`,`inv`.`invoice_punto_vta` AS `invoice_punto_vta`,`inv`.`invoice_cae` AS `invoice_cae`,(select count(0) from `appointments` `a2` where `a2`.`patient_id` = `a`.`patient_id` and `a2`.`status` in ('attended','completed')) AS `attended_appointments` from (((((`appointments` `a` left join `patients` `p` on(`a`.`patient_id` = `p`.`id`)) join `doctors` `d` on(`a`.`doctor_id` = `d`.`id`)) left join `institutions` `inst` on(`a`.`institution_id` = `inst`.`id`)) left join (select `transactions`.`appointment_id` AS `appointment_id`,sum(case when `transactions`.`status` = 'paid' and (`transactions`.`institution_id` is null and `transactions`.`coverage_id` is null) then `transactions`.`amount` else 0 end) AS `paid_amount`,sum(case when `transactions`.`status` = 'pending' and (`transactions`.`institution_id` is null and `transactions`.`coverage_id` is null) then `transactions`.`amount` else 0 end) AS `pending_amount`,sum(case when `transactions`.`status` = 'paid' and (`transactions`.`institution_id` is not null or `transactions`.`coverage_id` is not null) then `transactions`.`amount` else 0 end) AS `institution_paid_amount`,sum(case when `transactions`.`status` = 'pending' and (`transactions`.`institution_id` is not null or `transactions`.`coverage_id` is not null) then `transactions`.`amount` else 0 end) AS `institution_pending_amount`,max(case when (`transactions`.`institution_id` is null and `transactions`.`coverage_id` is null) then `transactions`.`method` else NULL end) AS `payment_method` from `transactions` where `transactions`.`is_withdrawal` = 0 group by `transactions`.`appointment_id`) `tx` on(`tx`.`appointment_id` = `a`.`id`)) left join (select `t`.`appointment_id` AS `appointment_id`,min(`i`.`cbte_nro`) AS `invoice_number`,min(`i`.`punto_vta`) AS `invoice_punto_vta`,min(`i`.`cae`) AS `invoice_cae` from (`invoices` `i` join `transactions` `t` on(`i`.`transaction_id` = `t`.`id`)) where `t`.`appointment_id` is not null group by `t`.`appointment_id`) `inv` on(`inv`.`appointment_id` = `a`.`id`));

-- ================================================================ 2. objetos nuevos

-- Turnos que ya usó una cobertura (los anulados no cuentan: su parte se borra o vuelve al saldo).
DROP FUNCTION IF EXISTS `fn_coverage_used`;
DELIMITER //
CREATE FUNCTION `fn_coverage_used`(p_coverage_id INT, p_exclude_appointment_id INT) RETURNS INT
    READS SQL DATA
BEGIN
    DECLARE v_used INT DEFAULT 0;
    SELECT COUNT(DISTINCT appointment_id) INTO v_used
      FROM transactions
     WHERE coverage_id = p_coverage_id
       AND appointment_id IS NOT NULL
       AND (p_exclude_appointment_id IS NULL OR appointment_id <> p_exclude_appointment_id)
       AND status IN ('paid', 'pending')
       AND COALESCE(is_withdrawal, 0) = 0;
    RETURN v_used;
END //
DELIMITER ;

-- Saldo a favor de una cobertura: lo que pagó el pagador por ese paciente y todavía no se imputó.
DROP FUNCTION IF EXISTS `fn_coverage_balance`;
DELIMITER //
CREATE FUNCTION `fn_coverage_balance`(p_coverage_id INT) RETURNS DECIMAL(12,2)
    READS SQL DATA
BEGIN
    DECLARE v_balance DECIMAL(12,2) DEFAULT 0;
    SELECT COALESCE(SUM(amount), 0) INTO v_balance
      FROM transactions
     WHERE coverage_id = p_coverage_id
       AND status = 'paid'
       AND appointment_id IS NULL AND request_id IS NULL AND rental_id IS NULL
       AND COALESCE(is_withdrawal, 0) = 0;
    RETURN v_balance;
END //
DELIMITER ;

-- Reparto del precio de un servicio entre pagadores y paciente.
--   Precio: el convenido de la primera cobertura que lo tenga; si no, el del médico para el servicio.
--   Coberturas que aplican: activas, del paciente, vigentes en p_date, sin médico o con ese médico,
--   que cubren el servicio y no agotaron sus turnos. En orden de prioridad, cada una cubre lo suyo
--   (todo / monto / % del precio) sin pasarse de lo que falta.
--   Paciente: el resto. Sin ninguna cobertura se aplica su ajuste particular como hasta ahora
--   (precio fijo solo en consulta presencial; si no, el % de recargo o descuento). Nunca negativo.
--   p_use_coverage = 0: sin coberturas (turno marcado "sin institución").
-- Deja el detalle en la tabla temporal tmp_price_split (coverage_id, institution_id, insurance_id,
-- amount) y devuelve precio y parte del paciente en los OUT. NO abre ni cierra transacción.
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

-- Para mostrar (finanzas, modal de turno): el reparto como filas. Una fila 'patient' y una por pagador.
DROP PROCEDURE IF EXISTS `sp_quote_price`;
DELIMITER //
CREATE PROCEDURE `sp_quote_price`(
    IN p_patient_id INT, IN p_doctor_id INT, IN p_service VARCHAR(30), IN p_date DATE, IN p_use_coverage TINYINT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_price DECIMAL(10,2);
    DECLARE v_patient DECIMAL(10,2);
    CALL sp_price_split(p_patient_id, p_doctor_id, p_service, COALESCE(p_date, fn_local_today()), p_use_coverage, NULL, v_price, v_patient);
    SELECT 'patient' AS payer, NULL AS coverage_id, NULL AS institution_id, NULL AS insurance_id,
           NULL AS payer_name, v_patient AS amount, v_price AS price
    UNION ALL
    SELECT 'coverage', s.coverage_id, s.institution_id, s.insurance_id,
           COALESCE(i.name, ins.name), s.amount, v_price
      FROM tmp_price_split s
      LEFT JOIN institutions i ON i.id = s.institution_id
      LEFT JOIN insurances ins ON ins.id = s.insurance_id;
    DROP TEMPORARY TABLE IF EXISTS tmp_price_split;
END //
DELIMITER ;

-- Imputa el saldo a favor de una cobertura a sus deudas pendientes, la más vieja primero.
-- La plata ya entró en la caja el día que llegó: no se crea un cobro nuevo, se ata un pedazo del
-- pago al turno (misma fecha y medio) y la deuda pendiente baja por ese monto. NO abre transacción.
DROP PROCEDURE IF EXISTS `sp_apply_coverage_balance`;
DELIMITER //
CREATE PROCEDURE `sp_apply_coverage_balance`(IN p_coverage_id INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_debt_id INT;
    DECLARE v_debt_amount DECIMAL(10,2);
    DECLARE v_appt INT;
    DECLARE v_doctor INT;
    DECLARE v_desc VARCHAR(255);
    DECLARE v_money_id INT;
    DECLARE v_money_amount DECIMAL(10,2);
    DECLARE v_piece DECIMAL(10,2);
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    apply_loop: LOOP
        SET v_debt_id = NULL, v_money_id = NULL;
        SELECT id, amount, appointment_id, doctor_id, description
          INTO v_debt_id, v_debt_amount, v_appt, v_doctor, v_desc
          FROM transactions
         WHERE coverage_id = p_coverage_id AND status = 'pending' AND amount > 0
           AND COALESCE(is_withdrawal, 0) = 0
         ORDER BY transaction_date, id LIMIT 1 FOR UPDATE;
        SELECT id, amount INTO v_money_id, v_money_amount
          FROM transactions
         WHERE coverage_id = p_coverage_id AND status = 'paid' AND amount > 0
           AND appointment_id IS NULL AND request_id IS NULL AND rental_id IS NULL
           AND COALESCE(is_withdrawal, 0) = 0
         ORDER BY transaction_date, id LIMIT 1 FOR UPDATE;
        IF v_debt_id IS NULL OR v_money_id IS NULL THEN LEAVE apply_loop; END IF;

        SET v_piece = LEAST(v_debt_amount, v_money_amount);
        IF v_piece = v_money_amount THEN
            UPDATE transactions
               SET appointment_id = v_appt,
                   description = LEFT(CONCAT('Pago adelantado imputado: ', COALESCE(v_desc, '')), 255)
             WHERE id = v_money_id;
        ELSE
            INSERT INTO transactions (type, amount, description, transaction_date, related_user_id, doctor_id,
                                      method, status, appointment_id, institution_id, coverage_id)
            SELECT type, v_piece, LEFT(CONCAT('Pago adelantado imputado: ', COALESCE(v_desc, '')), 255),
                   transaction_date, related_user_id, doctor_id, method, 'paid', v_appt, institution_id, coverage_id
              FROM transactions WHERE id = v_money_id;
            UPDATE transactions SET amount = amount - v_piece WHERE id = v_money_id;
        END IF;

        IF v_piece = v_debt_amount THEN
            DELETE FROM transactions WHERE id = v_debt_id;
        ELSE
            UPDATE transactions SET amount = amount - v_piece WHERE id = v_debt_id;
        END IF;
    END LOOP;
END //
DELIMITER ;

-- Genera las deudas de un turno según el reparto: la del paciente y una por pagador (atada a la
-- cobertura). Si la cobertura tiene saldo a favor, se imputa en el acto. Rechaza si el turno ya tiene
-- cobros. p_use_coverage = 0: turno sin cobertura. NO abre ni cierra transacción.
-- Devuelve una fila: price, patient_share, coverage_share.
DROP PROCEDURE IF EXISTS `sp_generate_appointment_debt`;
DELIMITER //
CREATE PROCEDURE `sp_generate_appointment_debt`(IN p_appointment_id INT, IN p_use_coverage TINYINT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_doctor INT;
    DECLARE v_patient INT;
    DECLARE v_type VARCHAR(20);
    DECLARE v_date DATE;
    DECLARE v_user INT;
    DECLARE v_name VARCHAR(100);
    DECLARE v_label VARCHAR(20);
    DECLARE v_price DECIMAL(10,2);
    DECLARE v_patient_share DECIMAL(10,2);
    DECLARE v_first_inst INT;
    DECLARE done INT DEFAULT FALSE;
    DECLARE s_cov INT;
    DECLARE s_inst INT;
    DECLARE s_amount DECIMAL(10,2);
    DECLARE cur CURSOR FOR SELECT coverage_id, institution_id, amount FROM tmp_split_copy;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    SELECT a.doctor_id, a.patient_id, a.type, DATE(a.appointment_date), p.user_id, p.full_name
      INTO v_doctor, v_patient, v_type, v_date, v_user, v_name
      FROM appointments a JOIN patients p ON p.id = a.patient_id
     WHERE a.id = p_appointment_id;
    IF v_doctor IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El turno no existe o no tiene paciente.';
    END IF;
    IF EXISTS (SELECT 1 FROM transactions WHERE appointment_id = p_appointment_id AND status <> 'void') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El turno ya tiene cobros generados.';
    END IF;

    SET v_label = IF(v_type = 'virtual', 'Virtual', 'Presencial');
    CALL sp_price_split(v_patient, v_doctor, IF(v_type = 'virtual', 'virtual_consultation', 'consultation'),
                        v_date, p_use_coverage, p_appointment_id, v_price, v_patient_share);
    DROP TEMPORARY TABLE IF EXISTS tmp_split_copy;
    CREATE TEMPORARY TABLE tmp_split_copy AS SELECT * FROM tmp_price_split;
    DROP TEMPORARY TABLE IF EXISTS tmp_price_split;

    IF v_patient_share > 0 THEN
        INSERT INTO transactions (type, amount, description, related_user_id, doctor_id, method, status,
                                  transaction_date, appointment_id)
        VALUES ('income_patient', v_patient_share, LEFT(CONCAT(v_label, ' Share: ', v_name), 255), v_user, v_doctor,
                'on_account', 'pending', v_local_now, p_appointment_id);
    END IF;

    SET done = FALSE;
    OPEN cur;
    split_loop: LOOP
        FETCH cur INTO s_cov, s_inst, s_amount;
        IF done THEN LEAVE split_loop; END IF;
        INSERT INTO transactions (type, amount, description, doctor_id, institution_id, coverage_id, method, status,
                                  transaction_date, appointment_id)
        VALUES ('income_patient', s_amount, LEFT(CONCAT(v_label, ' Institution Share: ', v_name), 255), v_doctor,
                s_inst, s_cov, 'on_account', 'pending', v_local_now, p_appointment_id);
        IF v_first_inst IS NULL THEN SET v_first_inst = s_inst; END IF;
        CALL sp_apply_coverage_balance(s_cov);
    END LOOP;
    CLOSE cur;

    -- El turno muestra la institución que paga (la primera), o ninguna si no paga una institución
    UPDATE appointments SET institution_id = v_first_inst WHERE id = p_appointment_id;
    CALL sp_sync_appointment_payment_status(p_appointment_id);

    SELECT v_price AS price, v_patient_share AS patient_share,
           COALESCE((SELECT SUM(amount) FROM tmp_split_copy), 0) AS coverage_share;
    DROP TEMPORARY TABLE IF EXISTS tmp_split_copy;
END //
DELIMITER ;

-- Pago de un pagador por un paciente (adelantado o de deudas ya generadas): entra a la caja hoy con
-- su medio, se imputa a las deudas pendientes de esa cobertura y lo que sobra queda como saldo a favor.
-- NO abre ni cierra transacción. Devuelve una fila: applied (imputado) y balance (saldo a favor).
DROP PROCEDURE IF EXISTS `sp_coverage_payment`;
DELIMITER //
CREATE PROCEDURE `sp_coverage_payment`(
    IN p_coverage_id INT, IN p_amount DECIMAL(10,2), IN p_method VARCHAR(50))
    MODIFIES SQL DATA
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_inst INT;
    DECLARE v_name VARCHAR(100);
    DECLARE v_before DECIMAL(12,2);

    SELECT c.institution_id, p.full_name INTO v_inst, v_name
      FROM patient_coverages c JOIN patients p ON p.id = c.patient_id WHERE c.id = p_coverage_id;
    IF v_name IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La cobertura no existe.';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto a pagar tiene que ser mayor a cero.';
    END IF;
    IF p_method IS NULL OR TRIM(p_method) = '' OR p_method IN ('on_account', 'bonified') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí un medio de pago válido.';
    END IF;

    SET v_before = fn_coverage_balance(p_coverage_id);
    INSERT INTO transactions (type, amount, description, transaction_date, institution_id, coverage_id, method, status)
    VALUES ('income_institution', p_amount, LEFT(CONCAT('Pago de cobertura: ', v_name), 255), v_local_now,
            v_inst, p_coverage_id, p_method, 'paid');
    CALL sp_apply_coverage_balance(p_coverage_id);

    SELECT p_amount - (fn_coverage_balance(p_coverage_id) - v_before) AS applied,
           fn_coverage_balance(p_coverage_id) AS balance;
END //
DELIMITER ;

-- Turno cancelado o ausente: se anula la parte de los pagadores. Lo pendiente se borra; lo pagado
-- vuelve al saldo a favor de su cobertura (y se imputa a otra deuda de esa cobertura si la hay).
-- La parte del paciente no se toca acá. NO abre ni cierra transacción. La llama la API al cancelar.
DROP PROCEDURE IF EXISTS `sp_annul_appointment_coverage`;
DELIMITER //
CREATE PROCEDURE `sp_annul_appointment_coverage`(IN p_appointment_id INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_cov INT;
    DECLARE cur CURSOR FOR SELECT coverage_id FROM tmp_annul_coverages;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    DROP TEMPORARY TABLE IF EXISTS tmp_annul_coverages;
    CREATE TEMPORARY TABLE tmp_annul_coverages AS
    SELECT DISTINCT coverage_id FROM transactions
     WHERE appointment_id = p_appointment_id AND coverage_id IS NOT NULL AND status IN ('paid', 'pending');

    DELETE FROM transactions
     WHERE appointment_id = p_appointment_id AND coverage_id IS NOT NULL AND status = 'pending';
    UPDATE transactions
       SET appointment_id = NULL,
           description = LEFT(CONCAT('Vuelve al saldo (turno anulado): ', COALESCE(description, '')), 255)
     WHERE appointment_id = p_appointment_id AND coverage_id IS NOT NULL AND status = 'paid';

    SET done = FALSE;
    OPEN cur;
    cov_loop: LOOP
        FETCH cur INTO v_cov;
        IF done THEN LEAVE cov_loop; END IF;
        CALL sp_apply_coverage_balance(v_cov);
    END LOOP;
    CLOSE cur;
    DROP TEMPORARY TABLE IF EXISTS tmp_annul_coverages;
    CALL sp_sync_appointment_payment_status(p_appointment_id);
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
