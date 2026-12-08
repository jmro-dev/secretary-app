-- Migration 42: cola de pendientes de revisión (pending_reviews) alimentada por fecha y hora actual
-- Origen: decisión del consultorio 2026-12-07: las correcciones de negocio NO se aplican por programa.
--         La base solo DETECTA y anota; una persona revisa y resuelve.
-- Requiere: migración 41 (fn_appointment_payment_status).
-- Rollback: 42_pending_reviews_queue_rollback.sql
--
-- Qué detecta sp_refresh_pending_reviews (lo corre el evento ev_refresh_pending_reviews cada hora):
--   kind 'payment_status'        : el estado de pago del turno no coincide con la regla de la 41.
--                                  Anota valor actual y sugerido. NO cambia el turno.
--   kind 'past_appointment_open' : el día del turno ya terminó (hora Argentina) y sigue 'pending' o
--                                  'confirmed' (no se marcó llegó / atendido / ausente / cancelado).
-- Ventana: una sola bandeja con los turnos desde hace N días en adelante (system_settings.review_window_days,
-- 90 por defecto; incluye futuros para el estado de pago). Lo más viejo no se revisa: los turnos de más
-- de 90 días se cerraron el 2026-12-07 ("el lío está hecho"). Un aviso abierto cuyo turno queda fuera de
-- la ventana se cierra solo (auto_closed, "superó la ventana de revisión").
-- Cierre automático del AVISO (no del turno): si la condición ya no se cumple (alguien corrigió el
-- turno, o el turno se borró), el aviso queda resuelto con resolution='auto_closed'.
-- Un solo aviso abierto por turno y tipo (open_key único).
-- Resuelto como 'kept' ("dejar como está"): no se vuelve a abrir mientras el turno siga igual
-- (mismo estado actual y misma sugerencia). Si el turno cambia y vuelve a no cumplir, se abre uno nuevo.
--
-- Hora local: se usa UTC_TIMESTAMP() - 3 h (Argentina, sin horario de verano), que no depende de la zona
-- del servidor (producción está en -03, la copia local en UTC).
-- El evento necesita event_scheduler=ON en el servidor (el script de aplicación lo verifica).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS `pending_reviews` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `entity_type` varchar(30) NOT NULL COMMENT 'appointment, transaction, ...',
  `entity_id` int(11) NOT NULL,
  `kind` varchar(40) NOT NULL COMMENT 'payment_status, past_appointment_open, ...',
  `current_value` varchar(50) DEFAULT NULL,
  `suggested_value` varchar(50) DEFAULT NULL,
  `reason` varchar(255) NOT NULL,
  `detected_at` datetime NOT NULL DEFAULT current_timestamp(),
  `resolved_at` datetime DEFAULT NULL,
  `resolved_by` int(11) DEFAULT NULL,
  `resolution` varchar(30) DEFAULT NULL COMMENT 'accepted, kept, corrected, auto_closed',
  `resolution_note` text DEFAULT NULL,
  `open_key` varchar(120) AS (IF(`resolved_at` IS NULL, CONCAT(`entity_type`, ':', `entity_id`, ':', `kind`), NULL)) PERSISTENT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pending_reviews_open` (`open_key`),
  KEY `idx_pending_reviews_state` (`resolved_at`, `kind`),
  KEY `idx_pending_reviews_entity` (`entity_type`, `entity_id`),
  CONSTRAINT `fk_pending_reviews_user` FOREIGN KEY (`resolved_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  COMMENT='Pendientes de revisión humana. La base detecta; una persona resuelve.';

INSERT IGNORE INTO `system_settings` (`setting_key`, `setting_value`)
VALUES ('review_window_days', '90');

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

DROP EVENT IF EXISTS `ev_refresh_pending_reviews`;
CREATE EVENT `ev_refresh_pending_reviews`
  ON SCHEDULE EVERY 1 HOUR
  STARTS CURRENT_TIMESTAMP + INTERVAL 5 MINUTE
  COMMENT 'Detecta pendientes de revisión (no modifica turnos)'
  DO CALL sp_refresh_pending_reviews();

SET sql_mode = @saved_sql_mode;
