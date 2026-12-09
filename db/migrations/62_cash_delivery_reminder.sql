-- Migration 62: aviso de entrega de caja a las 13 hs.
-- Origen: pedido del dueño 2026-12-09. Requiere: 46 (vistas de caja). Rollback: 62_cash_delivery_reminder_rollback.sql
--
-- Regla del negocio: la secretaria maneja la caja de cada médico (efectivo y pagos virtuales:
-- transferencia, débito, crédito, MercadoPago) y le entrega todo al médico en el corte del día, a las
-- 13 hs. Desde el corte, si ese médico tiene algo para entregar y HOY no se registró ninguna entrega,
-- la app le pregunta a la secretaria si ya entregó; lo pregunta hasta que diga que sí (puede posponer
-- 15 minutos). La entrega cierra todo lo pendiente hasta ese momento, en todos los medios
-- (sp_close_cash_until, sin cambios). Lo que se cobre después queda para la entrega siguiente.
--   1. system_settings 'cash_cutoff_time' = '13:00' (la hora del corte; se cambia ahí).
--   2. fn_cash_cutoff_at(): la hora del corte de hoy.
--   3. v_cash_reminder: por médico, lo que hay para entregar (efectivo, otros medios, total) y si
--      corresponde avisar (due).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES ('cash_cutoff_time', '13:00');

DROP FUNCTION IF EXISTS `fn_cash_cutoff_at`;
DELIMITER //
CREATE FUNCTION `fn_cash_cutoff_at`() RETURNS DATETIME
    NOT DETERMINISTIC READS SQL DATA
BEGIN
    DECLARE v_time VARCHAR(20);
    SET v_time = (SELECT TRIM(setting_value) FROM system_settings WHERE setting_key = 'cash_cutoff_time');
    IF v_time IS NULL OR v_time NOT REGEXP '^[0-2]?[0-9]:[0-5][0-9]$' THEN
        SET v_time = '13:00';
    END IF;
    RETURN TIMESTAMP(fn_local_today(), CONCAT(v_time, ':00'));
END //
DELIMITER ;

CREATE OR REPLACE VIEW `v_cash_reminder` AS
SELECT b.doctor_id,
       MAX(b.doctor_name) AS doctor_name,
       SUM(CASE WHEN b.channel = 'cash' THEN b.balance ELSE 0 END) AS cash_amount,
       SUM(CASE WHEN b.channel <> 'cash' THEN b.balance ELSE 0 END) AS other_amount,
       SUM(b.balance) AS total,
       fn_cash_cutoff_at() AS cutoff_at,
       (fn_local_now() >= fn_cash_cutoff_at()
        AND NOT EXISTS (SELECT 1 FROM transactions d
                         WHERE d.doctor_id = b.doctor_id AND d.status = 'paid'
                           AND (COALESCE(d.is_withdrawal, 0) = 1 OR d.type = 'withdrawal')
                           AND d.transaction_date >= fn_local_today())) AS due
  FROM v_cash_box b
 WHERE b.doctor_id IS NOT NULL AND b.channel NOT IN ('none', 'other') AND b.balance > 0.01
 GROUP BY b.doctor_id;

SET sql_mode = @saved_sql_mode;
