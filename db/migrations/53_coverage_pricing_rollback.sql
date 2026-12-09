-- Rollback de la migración 53: borra los objetos nuevos y vuelve a dejar las definiciones de la 45,
-- la 46 y del esquema base (regla vieja: cobro sin institution_id = del paciente).
-- Antes, revisar que no haya cobros de obra social (coverage_id sin institution_id): con la regla vieja
-- se verían como del paciente.
--   SELECT COUNT(*) FROM transactions WHERE coverage_id IS NOT NULL AND institution_id IS NULL;

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_annul_appointment_coverage`;
DROP PROCEDURE IF EXISTS `sp_coverage_payment`;
DROP PROCEDURE IF EXISTS `sp_generate_appointment_debt`;
DROP PROCEDURE IF EXISTS `sp_apply_coverage_balance`;
DROP PROCEDURE IF EXISTS `sp_quote_price`;
DROP PROCEDURE IF EXISTS `sp_price_split`;
DROP FUNCTION IF EXISTS `fn_coverage_balance`;
DROP FUNCTION IF EXISTS `fn_coverage_used`;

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
       AND institution_id IS NULL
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
           AND institution_id IS NULL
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
       AND institution_id IS NOT NULL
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
                                      method, status, request_id, appointment_id, institution_id)
            SELECT type, v_amount - v_remaining, description, transaction_date, related_user_id, doctor_id,
                   'on_account', 'pending', request_id, appointment_id, institution_id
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
       CASE WHEN t.appointment_id IS NOT NULL AND t.institution_id IS NOT NULL THEN 'appointment_institution'
            WHEN t.appointment_id IS NOT NULL THEN 'appointment_patient'
            WHEN t.request_id IS NOT NULL THEN 'request'
            WHEN t.rental_id IS NOT NULL THEN 'rental'
            WHEN t.institution_id IS NOT NULL THEN 'institution'
            ELSE 'unlinked' END AS origin,
       fn_debt_state(t.appointment_id, t.request_id, t.rental_id) AS debt_state,
       t.appointment_id, t.request_id, t.rental_id, t.institution_id, t.related_user_id,
       p.id AS patient_id, p.full_name AS patient_name,
       a.appointment_date, a.status AS appointment_status,
       t.description
  FROM transactions t
  LEFT JOIN appointments a ON a.id = t.appointment_id
  LEFT JOIN patients p ON p.id = COALESCE(a.patient_id,
                                         (SELECT p2.id FROM patients p2 WHERE p2.user_id = t.related_user_id LIMIT 1))
 WHERE t.status = 'pending'
   AND COALESCE(t.is_withdrawal, 0) = 0;

CREATE OR REPLACE VIEW `v_appointment_details` AS select `a`.`id` AS `id`,`a`.`appointment_date` AS `appointment_date`,`a`.`reason` AS `reason`,`a`.`cancellation_reason` AS `cancellation_reason`,`a`.`status` AS `status`,`a`.`payment_status` AS `payment_status`,case when `a`.`bonified` = 1 then 1 when coalesce(`tx`.`pending_amount`,0) > 0 then 0 when `a`.`institution_id` is not null and coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) = 0 then 1 else `a`.`is_paid` end AS `is_paid`,`a`.`type` AS `type`,`a`.`is_out_of_hours` AS `is_out_of_hours`,`a`.`bonified` AS `bonified`,case when `a`.`bonified` = 1 then 0.00 when `a`.`institution_id` is not null then coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) else greatest(coalesce(`a`.`cost`,0),coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0)) end AS `cost`,greatest(coalesce(`a`.`cost`,0),coalesce(`tx`.`paid_amount`,0) + coalesce(`tx`.`pending_amount`,0) + coalesce(`tx`.`institution_paid_amount`,0) + coalesce(`tx`.`institution_pending_amount`,0),coalesce(`inst`.`base_price`,0)) AS `total_cost`,`a`.`google_event_id` AS `google_event_id`,`a`.`rescheduled_from_date` AS `rescheduled_from_date`,`a`.`duration` AS `duration`,`a`.`created_at` AS `created_at`,`a`.`confirmed_at` AS `confirmed_at`,`a`.`arrived_at` AS `arrived_at`,`a`.`completed_at` AS `completed_at`,`a`.`paid_at` AS `paid_at`,`a`.`patient_id` AS `patient_id`,`p`.`full_name` AS `patient_name`,`p`.`dni` AS `patient_dni`,`p`.`phone` AS `patient_phone`,`p`.`behavior_rating` AS `behavior_rating`,`a`.`doctor_id` AS `doctor_id`,`d`.`full_name` AS `doctor_name`,`d`.`afip_cuit` AS `doctor_cuit`,`a`.`institution_id` AS `institution_id`,`inst`.`name` AS `institution_name`,coalesce(`inst`.`base_price`,0) AS `institution_base_price`,coalesce(`tx`.`paid_amount`,0) AS `paid_amount`,coalesce(`tx`.`pending_amount`,0) AS `pending_amount`,coalesce(`tx`.`institution_paid_amount`,0) AS `institution_paid_amount`,coalesce(`tx`.`institution_pending_amount`,0) AS `institution_pending_amount`,`tx`.`payment_method` AS `payment_method`,`inv`.`invoice_number` AS `invoice_number`,`inv`.`invoice_punto_vta` AS `invoice_punto_vta`,`inv`.`invoice_cae` AS `invoice_cae`,(select count(0) from `appointments` `a2` where `a2`.`patient_id` = `a`.`patient_id` and `a2`.`status` in ('attended','completed')) AS `attended_appointments` from (((((`appointments` `a` left join `patients` `p` on(`a`.`patient_id` = `p`.`id`)) join `doctors` `d` on(`a`.`doctor_id` = `d`.`id`)) left join `institutions` `inst` on(`a`.`institution_id` = `inst`.`id`)) left join (select `transactions`.`appointment_id` AS `appointment_id`,sum(case when `transactions`.`status` = 'paid' and `transactions`.`institution_id` is null then `transactions`.`amount` else 0 end) AS `paid_amount`,sum(case when `transactions`.`status` = 'pending' and `transactions`.`institution_id` is null then `transactions`.`amount` else 0 end) AS `pending_amount`,sum(case when `transactions`.`status` = 'paid' and `transactions`.`institution_id` is not null then `transactions`.`amount` else 0 end) AS `institution_paid_amount`,sum(case when `transactions`.`status` = 'pending' and `transactions`.`institution_id` is not null then `transactions`.`amount` else 0 end) AS `institution_pending_amount`,max(case when `transactions`.`institution_id` is null then `transactions`.`method` else NULL end) AS `payment_method` from `transactions` where `transactions`.`is_withdrawal` = 0 group by `transactions`.`appointment_id`) `tx` on(`tx`.`appointment_id` = `a`.`id`)) left join (select `t`.`appointment_id` AS `appointment_id`,min(`i`.`cbte_nro`) AS `invoice_number`,min(`i`.`punto_vta`) AS `invoice_punto_vta`,min(`i`.`cae`) AS `invoice_cae` from (`invoices` `i` join `transactions` `t` on(`i`.`transaction_id` = `t`.`id`)) where `t`.`appointment_id` is not null group by `t`.`appointment_id`) `inv` on(`inv`.`appointment_id` = `a`.`id`));

SET sql_mode = @saved_sql_mode;
