-- Migration 44: los deudores quedan en la cola "Para revisar" hasta que paguen.
-- Origen: regla del consultorio 2026-12-07: "se debe mantener en lista los deudores porque es fácil
--         rastrearlos para conseguir el pago".
-- Requiere: migración 43.
-- Rollback: 44_pending_reviews_debtors_rollback.sql
--
-- Nuevo tipo de aviso 'debt' (deudor): turno atendido (arrived / completed) o que confirmó y no vino
-- (absent con confirmed_at), con cobro pendiente según la regla de la 41 (debt o partial).
--   - Se cierra solo cuando ya no debe: se registró el pago o se bonificó (desde la ventana del turno).
--   - Un turno que figura 'paid' no es deudor ("si están pagados, están pagados", regla de la 41).
--   - Misma ventana de 90 días que el resto de la cola: lo más viejo se cerró el 2026-12-07.
--   - El motivo muestra el monto ("Debe $X del turno del ...") y se actualiza en cada refresco.
-- Los avisos 'payment_status' cuya sugerencia es deuda pasan a este tipo (se cierran con la nota
-- "Pasa a la lista de deudores" y entra el aviso 'debt'). No modifica turnos.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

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

    -- 1. Cerrar avisos cuya condición ya no se cumple (no toca turnos)
    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = CASE WHEN a.id IS NULL THEN 'El turno ya no existe'
                                    WHEN (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))) THEN 'Pasa a la lista de deudores'
                                    ELSE 'Se corrigió el turno; la condición ya no se cumple' END
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status'
       AND (a.id IS NULL
            OR a.payment_status <=> fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status)
            OR (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))));

    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', CONCAT('El turno se marcó como ', a.status))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'past_appointment_open'
       AND (a.id IS NULL OR a.status NOT IN ('pending', 'confirmed'));

    -- Deudor: se cierra solo cuando ya no debe (se registró el pago o se bonificó) o si el turno se borró.
    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', 'Se registró el pago o se bonificó')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'debt'
       AND (a.id IS NULL OR NOT (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL))));

    -- 2. Avisos abiertos cuyo turno quedó fuera de la ventana: se cierran (no se revisa lo tan viejo)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = CONCAT('Superó la ventana de revisión de ', v_window, ' días sin resolverse')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind IN ('payment_status', 'past_appointment_open', 'debt')
       AND DATE(a.appointment_date) < v_from;

    -- 3. Actualizar valores de avisos de pago abiertos (la sugerencia puede haber cambiado)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = COALESCE(a.payment_status, 'NULL'),
           r.suggested_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status)
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status';

    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status),
           r.reason = CONCAT('Debe $', FORMAT((SELECT COALESCE(SUM(t.amount), 0) FROM transactions t WHERE t.appointment_id = a.id AND t.status = 'pending'), 0, 'es_AR'),
                             ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'debt';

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
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL)));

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

    -- Deudores: atendidos (o confirmaron y no vinieron) con cobro pendiente. Quedan en la lista hasta que paguen.
    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'debt',
           fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status), NULL,
           CONCAT('Debe $', FORMAT((SELECT COALESCE(SUM(t.amount), 0) FROM transactions t WHERE t.appointment_id = a.id AND t.status = 'pending'), 0, 'es_AR'),
                  ' del turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'))
      FROM appointments a
     WHERE DATE(a.appointment_date) >= v_from
       AND (fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status) IN ('debt', 'partial')
            AND (a.status IN ('arrived', 'completed') OR (a.status = 'absent' AND a.confirmed_at IS NOT NULL)));
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
