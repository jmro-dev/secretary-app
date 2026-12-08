-- Migration 45: cobrar desde el turno lo que debe el PACIENTE, sin tocar la parte de la institución.
-- Origen: revisión del botón "Pagar" del turno (2026-12-07). La app proponía el precio de lista del
--         médico y borraba todos los pendientes del turno (incluida la parte de la institución) para
--         crear un cobro nuevo por lo que se tipeara. Ej.: turno 3234, pagó 40.000 y debe 40.000; el
--         modal ofrecía 80.000 y quedaba 120.000 cobrado.
-- Requiere: migraciones 41 (fn_appointment_payment_status) y 44 (deudores).
-- Rollback: 45_appointment_patient_payment_rollback.sql
--
-- La base es la que sabe cuánto debe el paciente y cómo se imputa un pago; la API solo la llama.
--
-- Objetos:
--   1. fn_appointment_patient_pending(id): lo que debe el paciente por el turno = pendientes del turno
--      sin institución (institution_id IS NULL). La parte de la institución se cobra desde Instituciones.
--   2. sp_pay_appointment_debt(id, monto, medio, prefijo): imputa un pago a los pendientes del paciente
--      de ese turno, el más viejo primero. Un pago parcial deja el resto pendiente ('on_account').
--      Rechaza (SQLSTATE 45000, mensaje en español) monto <= 0, monto mayor a lo que debe, medio vacío
--      o no válido, turno inexistente o sin deuda del paciente.
--      NO abre ni cierra transacción: la API la maneja (un pago puede tener varios medios = varios CALL).
--      La parte pagada queda con fecha de hoy (hora local) para que entre en la caja del día.
--      Devuelve una fila: paid (lo imputado) y pending_after (lo que sigue debiendo el paciente).
--   3. fn_appointment_institution_pending(id): la parte de la institución pendiente del turno.
--   4. sp_pay_institution_debt(institución, monto, medio, ids): cobro a la institución (pantalla
--      Instituciones); pasa a la base la lógica de financeService.payInstitutionDebt.
--   Convención (la misma de v_appointment_details): un cobro del turno con institution_id es la parte
--   de la institución; sin institution_id, la del paciente.
--   5. sp_refresh_pending_reviews: igual que en la 44, pero deudor = condición de la 44 Y el paciente
--      debe algo (fn_appointment_patient_pending > 0). Un paciente que pagó su parte no queda como
--      deudor porque la institución todavía no pagó. El "Debe $X" del motivo también es solo del paciente.
--      Nuevo tipo de aviso 'institution_debt' (deuda de institución): turno atendido (o que confirmó y
--      no vino) con la parte de la institución pendiente. Motivo "<Institución> debe $X del turno del ...".
--      Se cierra solo cuando la institución paga (desde Instituciones). Misma ventana de 90 días.
-- No modifica turnos ni cobros existentes. En el primer refresco se cierran solos los avisos de deudor
-- que eran solo deuda de institución ("Se registró el pago o se bonificó").

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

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

-- Parte de la institución de un turno (lo que se cobra desde la pantalla Instituciones).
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

-- Cobro a una institución: imputa el pago a sus pendientes (todos, o solo los ids elegidos en
-- p_transaction_ids, lista separada por comas), el más viejo primero. Un pago parcial deja el resto
-- pendiente; lo que sobra queda como pago adelantado de la institución ('income_institution').
-- Reemplaza la lógica que la API tenía en financeService.payInstitutionDebt (mismo comportamiento),
-- salvo que la parte pagada queda con fecha de hoy para que entre en la caja del día.
-- NO abre ni cierra transacción. Devuelve una fila: paid (imputado a deudas) y advance (adelanto).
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

DROP PROCEDURE IF EXISTS `sp_refresh_pending_reviews`;
DELIMITER //
CREATE PROCEDURE `sp_refresh_pending_reviews`()
BEGIN
    DECLARE v_local_now DATETIME DEFAULT UTC_TIMESTAMP() - INTERVAL 3 HOUR;
    DECLARE v_window INT DEFAULT 90;
    DECLARE v_from DATE;

    SELECT COALESCE(MAX(CAST(setting_value AS UNSIGNED)), 90) INTO v_window
      FROM system_settings WHERE setting_key = 'review_window_days';
    IF v_window IS NULL OR v_window < 1 THEN SET v_window = 90; END IF;
    SET v_from = DATE(v_local_now) - INTERVAL v_window DAY;

    -- Deudor (en todo este procedimiento): atendido (arrived / completed) o confirmó y no vino,
    -- con cobro pendiente según la regla de la 41 (debt o partial) Y el paciente debe algo
    -- (la parte de la institución se sigue en Instituciones).

    -- 1. Cerrar avisos cuya condición ya no se cumple (no toca turnos)
    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = CASE WHEN a.id IS NULL THEN 'El turno ya no existe'
                                    WHEN (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_patient_pending(a.id) > 0) THEN 'Pasa a la lista de deudores'
                                    ELSE 'Se corrigió el turno; la condición ya no se cumple' END
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status'
       AND (a.id IS NULL
            OR a.payment_status <=> fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status)
            OR (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_patient_pending(a.id) > 0));

    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', CONCAT('El turno se marcó como ', a.status))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'past_appointment_open'
       AND (a.id IS NULL OR a.status NOT IN ('pending', 'confirmed'));

    -- Deudor: se cierra solo cuando el paciente ya no debe (pagó o se bonificó) o si el turno se borró.
    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', 'Se registró el pago o se bonificó')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'debt'
       AND (a.id IS NULL OR NOT (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_patient_pending(a.id) > 0));

    -- Deuda de institución: se cierra sola cuando la institución pagó su parte o si el turno se borró.
    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', 'La institución pagó su parte')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'institution_debt'
       AND (a.id IS NULL OR NOT (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_institution_pending(a.id) > 0));

    -- 2. Avisos abiertos cuyo turno quedó fuera de la ventana: se cierran (no se revisa lo tan viejo)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = CONCAT('Superó la ventana de revisión de ', v_window, ' días sin resolverse')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind IN ('payment_status', 'past_appointment_open', 'debt', 'institution_debt')
       AND DATE(a.appointment_date) < v_from;

    -- 3. Actualizar valores de avisos abiertos (la sugerencia o el monto pueden haber cambiado)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = COALESCE(a.payment_status, 'NULL'),
           r.suggested_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status)
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status';

    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status),
           r.reason = CONCAT('Debe $', FORMAT(fn_appointment_patient_pending(a.id), 0, 'es_AR'),
                             ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'debt';

    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status),
           r.reason = CONCAT(COALESCE((SELECT i.name FROM transactions t JOIN institutions i ON i.id = t.institution_id
                              WHERE t.appointment_id = a.id AND t.status = 'pending' ORDER BY t.id LIMIT 1), 'La institución'),
                             ' debe $', FORMAT(fn_appointment_institution_pending(a.id), 0, 'es_AR'),
                             ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'institution_debt';

    -- 4. Detectar nuevos dentro de la ventana (INSERT IGNORE: no duplica avisos abiertos).
    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'payment_status',
           COALESCE(a.payment_status, 'NULL'),
           fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status),
           CONCAT('Estado de pago no coincide con la regla (turno ', a.status,
                  IF(a.confirmed_at IS NOT NULL, ', confirmado', ''), ', ',
                  DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'), ')')
      FROM appointments a
     WHERE DATE(a.appointment_date) >= v_from
       AND NOT (a.payment_status <=> fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status))
       AND NOT (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_patient_pending(a.id) > 0);

    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'past_appointment_open',
           a.status, NULL,
           CONCAT('El turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'),
                  ' ya pasó y sigue como ', a.status, ': marcar llegó/atendido, ausente o cancelado')
      FROM appointments a
     WHERE a.status IN ('pending', 'confirmed')
       AND DATE(a.appointment_date) >= v_from
       AND DATE(a.appointment_date) < DATE(v_local_now);

    -- Deudores: quedan en la lista hasta que el paciente pague su parte.
    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'debt',
           fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status), NULL,
           CONCAT('Debe $', FORMAT(fn_appointment_patient_pending(a.id), 0, 'es_AR'),
                  ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
      FROM appointments a
     WHERE DATE(a.appointment_date) >= v_from
       AND (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_patient_pending(a.id) > 0);

    -- Deudas de institución: quedan en la lista hasta que la institución pague su parte.
    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'institution_debt',
           fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status), NULL,
           CONCAT(COALESCE((SELECT i.name FROM transactions t JOIN institutions i ON i.id = t.institution_id
                              WHERE t.appointment_id = a.id AND t.status = 'pending' ORDER BY t.id LIMIT 1), 'La institución'),
                  ' debe $', FORMAT(fn_appointment_institution_pending(a.id), 0, 'es_AR'),
                  ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
      FROM appointments a
     WHERE DATE(a.appointment_date) >= v_from
       AND (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))
            AND fn_appointment_institution_pending(a.id) > 0);
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
