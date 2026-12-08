-- Migration 43 Rollback: vuelve a la versión de la 42 de sp_refresh_pending_reviews
-- (no reabre los avisos resueltos como 'kept' mientras el turno siga igual).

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
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', 'Se corrigió el turno; la condición ya no se cumple')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status'
       AND (a.id IS NULL OR a.payment_status <=> fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status));

    UPDATE pending_reviews r
      LEFT JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = IF(a.id IS NULL, 'El turno ya no existe', CONCAT('El turno se marcó como ', a.status))
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'past_appointment_open'
       AND (a.id IS NULL OR a.status NOT IN ('pending', 'confirmed'));

    -- 2. Avisos abiertos cuyo turno quedó fuera de la ventana: se cierran (no se revisa lo tan viejo)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.resolved_at = NOW(), r.resolution = 'auto_closed',
           r.resolution_note = CONCAT('Superó la ventana de revisión de ', v_window, ' días sin resolverse')
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind IN ('payment_status', 'past_appointment_open')
       AND DATE(a.appointment_date) < v_from;

    -- 3. Actualizar valores de avisos de pago abiertos (la sugerencia puede haber cambiado)
    UPDATE pending_reviews r
      JOIN appointments a ON a.id = r.entity_id
       SET r.current_value = COALESCE(a.payment_status, 'NULL'),
           r.suggested_value = fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status)
     WHERE r.resolved_at IS NULL AND r.entity_type = 'appointment'
       AND r.kind = 'payment_status';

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
       AND NOT EXISTS (SELECT 1 FROM pending_reviews k
                        WHERE k.entity_type = 'appointment' AND k.entity_id = a.id AND k.kind = 'payment_status'
                          AND k.resolution = 'kept'
                          AND k.current_value <=> COALESCE(a.payment_status, 'NULL')
                          AND k.suggested_value <=> fn_appointment_payment_status(a.id, a.status, a.confirmed_at, a.payment_status));

    INSERT IGNORE INTO pending_reviews (entity_type, entity_id, kind, current_value, suggested_value, reason)
    SELECT 'appointment', a.id,
           'past_appointment_open',
           a.status, NULL,
           CONCAT('El turno del ', DATE_FORMAT(a.appointment_date, '%d/%m/%Y %H:%i'),
                  ' ya pasó y sigue como ', a.status, ': marcar llegó/atendido, ausente o cancelado')
      FROM appointments a
     WHERE a.status IN ('pending', 'confirmed')
       AND DATE(a.appointment_date) >= v_from
       AND DATE(a.appointment_date) < DATE(v_local_now)
       AND NOT EXISTS (SELECT 1 FROM pending_reviews k
                        WHERE k.entity_type = 'appointment' AND k.entity_id = a.id AND k.kind = 'past_appointment_open'
                          AND k.resolution = 'kept' AND k.current_value <=> a.status);
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
