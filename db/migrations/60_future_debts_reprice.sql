-- Migration 60: lo "a futuro" en Finanzas y el precio del día de la atención.
-- Origen: revisión de Finanzas 2026-12-09. Requiere: 53 y 59. Rollback: 60_future_debts_reprice_rollback.sql
--
-- Regla del negocio (definida 2026-12-09): un turno o un pedido se cobra al precio vigente el DÍA DE LA
-- ATENCIÓN, no el del día en que se dio. Un pedido (receta, licencia, certificado) se pide, se hace
-- (plazo ~72 hs), se entrega y se cobra: mientras no está hecho su deuda es "a futuro", como un turno
-- que todavía no llegó.
--   1. fn_debt_state: pedido sin hacer (pending/consult) -> 'scheduled'; rechazado -> 'not_applicable'.
--   2. sp_reprice_request(pedido, OUT resultado): recalcula la deuda de un pedido sin hacer y sin pagos
--      con el precio de hoy (solo si cambió).
--   3. sp_reprice_future(médico o NULL = todos, solo_ver): recalcula los turnos futuros sin pagos del
--      paciente (sp_reprice_appointment) y los pedidos sin hacer cuyo monto no coincide con el precio
--      de hoy. Con solo_ver = 1 no cambia nada: devuelve la lista de lo que cambiaría.
--      El servidor lo llama al guardar los precios en Configuración de doctores.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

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
    DECLARE v_req_status VARCHAR(20);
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
        SELECT COUNT(*), MAX(payment_status), MAX(status) INTO v_found, v_req_pay, v_req_status
          FROM medical_requests WHERE id = p_request_id;
        IF v_found = 0 THEN RETURN 'unlinked'; END IF;
        IF v_req_pay IN ('paid', 'bonified') OR v_req_status = 'rejected' THEN RETURN 'not_applicable'; END IF;
        IF v_req_status IN ('pending', 'consult') THEN RETURN 'scheduled'; END IF;
        RETURN 'owed';
    END IF;
    IF p_rental_id IS NOT NULL THEN RETURN 'owed'; END IF;
    RETURN 'unlinked';
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_reprice_request`;
DELIMITER //
CREATE PROCEDURE `sp_reprice_request`(IN p_request_id INT, OUT p_result VARCHAR(20))
    MODIFIES SQL DATA
BEGIN
    DECLARE v_status VARCHAR(20);
    DECLARE v_pay VARCHAR(20);
    DECLARE v_patient INT;
    DECLARE v_doctor INT;
    DECLARE v_service VARCHAR(30);
    DECLARE v_price DECIMAL(10,2);
    DECLARE v_share DECIMAL(10,2);
    DECLARE v_current DECIMAL(10,2);
    DECLARE v_tx INT;
    DECLARE v_new INT DEFAULT 0;

    SELECT status, payment_status, patient_id, doctor_id,
           CASE type WHEN 'license' THEN 'medical_license' ELSE type END
      INTO v_status, v_pay, v_patient, v_doctor, v_service
      FROM medical_requests WHERE id = p_request_id FOR UPDATE;

    IF v_status IS NULL THEN
        SET p_result = 'no_existe';
    ELSEIF v_status NOT IN ('pending', 'consult') THEN
        SET p_result = 'ya_hecho';
    ELSEIF v_pay = 'bonified' THEN
        SET p_result = 'bonificado';
    ELSEIF EXISTS (SELECT 1 FROM transactions WHERE request_id = p_request_id AND status = 'paid') THEN
        SET p_result = 'con_pagos';
    ELSEIF NOT EXISTS (SELECT 1 FROM transactions WHERE request_id = p_request_id AND status = 'pending') THEN
        SET p_result = 'sin_cobros';
    ELSE
        CALL sp_price_split(v_patient, v_doctor, v_service, fn_local_today(), 1, NULL, v_price, v_share);
        DROP TEMPORARY TABLE IF EXISTS tmp_price_split;
        SELECT COALESCE(SUM(amount), 0), MIN(id) INTO v_current, v_tx
          FROM transactions WHERE request_id = p_request_id AND status = 'pending';
        IF v_current = v_share THEN
            SET p_result = 'igual';
        ELSE
            IF v_share > 0 THEN
                INSERT INTO transactions (type, amount, description, transaction_date, related_user_id, doctor_id,
                                          method, status, request_id)
                SELECT type, v_share, description, transaction_date, related_user_id, doctor_id,
                       method, 'pending', request_id
                  FROM transactions WHERE id = v_tx;
                SET v_new = LAST_INSERT_ID();
            END IF;
            -- Se borra la deuda vieja (queda la nueva, si el precio de hoy no es $0)
            DELETE FROM transactions WHERE request_id = p_request_id AND status = 'pending' AND id <> v_new;
            CALL sp_sync_request_payment_status(p_request_id);
            SET p_result = 'recalculado';
        END IF;
    END IF;
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_reprice_future`;
DELIMITER //
CREATE PROCEDURE `sp_reprice_future`(IN p_doctor_id INT, IN p_dry_run TINYINT)
    MODIFIES SQL DATA
BEGIN
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_kind VARCHAR(10);
    DECLARE v_id INT;
    DECLARE v_patient INT;
    DECLARE v_doctor INT;
    DECLARE v_service VARCHAR(30);
    DECLARE v_date DATE;
    DECLARE v_cov TINYINT;
    DECLARE v_price DECIMAL(10,2);
    DECLARE v_share DECIMAL(10,2);
    DECLARE v_cov_now DECIMAL(10,2);
    DECLARE v_result VARCHAR(20);
    DECLARE cur CURSOR FOR
        SELECT kind, id, patient_id, doctor_id, service, fecha, use_cov FROM tmp_reprice_todo ORDER BY fecha, id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    DROP TEMPORARY TABLE IF EXISTS tmp_reprice_todo;
    CREATE TEMPORARY TABLE tmp_reprice_todo AS
    SELECT 'turno' AS kind, a.id, a.patient_id, a.doctor_id,
           CAST(IF(a.type = 'virtual', 'virtual_consultation', 'consultation') AS CHAR(30)) AS service,
           DATE(a.appointment_date) AS fecha,
           EXISTS (SELECT 1 FROM transactions x WHERE x.appointment_id = a.id AND x.status IN ('paid', 'pending')
                     AND (x.institution_id IS NOT NULL OR x.coverage_id IS NOT NULL)) AS use_cov
      FROM appointments a
     WHERE (p_doctor_id IS NULL OR a.doctor_id = p_doctor_id)
       AND DATE(a.appointment_date) >= fn_local_today()
       AND a.status IN ('pending', 'confirmed', 'rescheduled', 'reserved')
       AND a.patient_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM transactions t WHERE t.appointment_id = a.id AND t.status = 'pending')
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.appointment_id = a.id AND t.status <> 'void'
                         AND NOT (t.status = 'pending' OR (t.status = 'paid' AND t.coverage_id IS NOT NULL)))
    UNION ALL
    SELECT 'pedido', r.id, r.patient_id, r.doctor_id,
           CAST(CASE r.type WHEN 'license' THEN 'medical_license' ELSE r.type END AS CHAR(30)),
           fn_local_today(), 1
      FROM medical_requests r
     WHERE (p_doctor_id IS NULL OR r.doctor_id = p_doctor_id)
       AND r.status IN ('pending', 'consult') AND COALESCE(r.payment_status, '') <> 'bonified'
       AND EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'pending')
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.id AND t.status = 'paid');

    DROP TEMPORARY TABLE IF EXISTS tmp_reprice_out;
    CREATE TEMPORARY TABLE tmp_reprice_out (
        kind VARCHAR(10), id INT, fecha DATE, doctor_id INT,
        paciente_antes DECIMAL(10,2), paciente_despues DECIMAL(10,2),
        cobertura_antes DECIMAL(10,2), cobertura_despues DECIMAL(10,2), resultado VARCHAR(20));

    OPEN cur;
    read_loop: LOOP
        FETCH cur INTO v_kind, v_id, v_patient, v_doctor, v_service, v_date, v_cov;
        IF done THEN LEAVE read_loop; END IF;

        CALL sp_price_split(v_patient, v_doctor, v_service, v_date, v_cov,
                            IF(v_kind = 'turno', v_id, NULL), v_price, v_share);
        SELECT COALESCE(SUM(amount), 0) INTO v_cov_now FROM tmp_price_split;
        DROP TEMPORARY TABLE IF EXISTS tmp_price_split;
        IF v_kind = 'pedido' THEN SET v_cov_now = 0; END IF;   -- de un pedido se cobra solo la parte del paciente

        INSERT INTO tmp_reprice_out
        SELECT v_kind, v_id, v_date, v_doctor,
               COALESCE(SUM(CASE WHEN t.status = 'pending' AND t.institution_id IS NULL AND t.coverage_id IS NULL THEN t.amount END), 0),
               v_share,
               COALESCE(SUM(CASE WHEN t.institution_id IS NOT NULL OR t.coverage_id IS NOT NULL THEN t.amount END), 0),
               v_cov_now, NULL
          FROM transactions t
         WHERE t.status IN ('pending', 'paid')
           AND ((v_kind = 'turno' AND t.appointment_id = v_id) OR (v_kind = 'pedido' AND t.request_id = v_id));
    END LOOP;
    CLOSE cur;

    DELETE FROM tmp_reprice_out WHERE paciente_antes = paciente_despues AND cobertura_antes = cobertura_despues;

    IF COALESCE(p_dry_run, 1) = 0 THEN
        BEGIN
            DECLARE done2 INT DEFAULT FALSE;
            DECLARE cur2 CURSOR FOR SELECT kind, id FROM tmp_reprice_out;
            DECLARE CONTINUE HANDLER FOR NOT FOUND SET done2 = TRUE;
            DROP TEMPORARY TABLE IF EXISTS tmp_reprice_ids;
            CREATE TEMPORARY TABLE tmp_reprice_ids (kind VARCHAR(10), id INT, resultado VARCHAR(20));
            OPEN cur2;
            loop2: LOOP
                FETCH cur2 INTO v_kind, v_id;
                IF done2 THEN LEAVE loop2; END IF;
                IF v_kind = 'turno' THEN
                    CALL sp_reprice_appointment(v_id, v_result);
                ELSE
                    CALL sp_reprice_request(v_id, v_result);
                END IF;
                INSERT INTO tmp_reprice_ids VALUES (v_kind, v_id, v_result);
            END LOOP;
            CLOSE cur2;
            UPDATE tmp_reprice_out o JOIN tmp_reprice_ids i ON i.kind = o.kind AND i.id = o.id
               SET o.resultado = i.resultado;
            DROP TEMPORARY TABLE IF EXISTS tmp_reprice_ids;
        END;
    ELSE
        UPDATE tmp_reprice_out SET resultado = 'cambiaria';
    END IF;

    SELECT kind, id, fecha, doctor_id, paciente_antes, paciente_despues, cobertura_antes, cobertura_despues, resultado
      FROM tmp_reprice_out ORDER BY fecha, kind, id;
    DROP TEMPORARY TABLE IF EXISTS tmp_reprice_out;
    DROP TEMPORARY TABLE IF EXISTS tmp_reprice_todo;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
