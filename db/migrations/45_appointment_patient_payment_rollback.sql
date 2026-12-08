-- Migration 45 Rollback: borra los objetos de la 45 y vuelve a la versión de la 44 de
-- sp_refresh_pending_reviews (deudor = cualquier pendiente del turno, incluida la parte de institución;
-- sin avisos 'institution_debt', que se cierran).
-- Ojo: la API de la 45 llama a sp_pay_appointment_debt y sp_pay_institution_debt; antes de este
-- rollback hay que volver a desplegar la versión anterior de la app.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

UPDATE pending_reviews
   SET resolved_at = NOW(), resolution = 'auto_closed', resolution_note = 'Rollback de la migración 45'
 WHERE resolved_at IS NULL AND kind = 'institution_debt';

DROP PROCEDURE IF EXISTS `sp_pay_appointment_debt`;
DROP PROCEDURE IF EXISTS `sp_pay_institution_debt`;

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

-- Las funciones se borran al final: el procedimiento de la 45 ya no existe y el de la 44 no las usa.
DROP FUNCTION IF EXISTS `fn_appointment_patient_pending`;
DROP FUNCTION IF EXISTS `fn_appointment_institution_pending`;

SET sql_mode = @saved_sql_mode;
