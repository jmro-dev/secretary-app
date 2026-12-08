-- Rollback de la migración 49: saca las reglas, los triggers, la función y el procedimiento, y
-- devuelve la marca is_out_of_hours y break_duration a los valores guardados en
-- `correccion_sobreturnos_2026_12_07` (después borra esa tabla).
-- Los turnos creados o cambiados después de la 49 conservan la marca que calculó la base.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

ALTER TABLE `doctors`
  DROP CONSTRAINT IF EXISTS `chk_doctors_appointment_duration`,
  DROP CONSTRAINT IF EXISTS `chk_doctors_break_duration`,
  DROP CONSTRAINT IF EXISTS `chk_doctors_overturn_range`;
ALTER TABLE `doctor_schedules`
  DROP CONSTRAINT IF EXISTS `chk_doctor_schedules_day`,
  DROP CONSTRAINT IF EXISTS `chk_doctor_schedules_range`;

DROP TRIGGER IF EXISTS `trg_appointments_out_of_hours_ins`;
DROP TRIGGER IF EXISTS `trg_appointments_out_of_hours_upd`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_ins`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_upd`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_del`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_ins`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_upd`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_del`;
DROP PROCEDURE IF EXISTS `sp_refresh_out_of_hours`;
DROP FUNCTION IF EXISTS `fn_appointment_out_of_hours`;

CREATE TABLE IF NOT EXISTS `correccion_sobreturnos_2026_12_07` (
    `tabla` VARCHAR(30) NOT NULL, `fila_id` INT NOT NULL, `campo` VARCHAR(40) NOT NULL,
    `valor_antes` VARCHAR(20) NULL, `valor_nuevo` VARCHAR(20) NULL, `corregido_at` DATETIME NOT NULL,
    PRIMARY KEY (`tabla`, `fila_id`, `campo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

UPDATE appointments a
  JOIN `correccion_sobreturnos_2026_12_07` c
    ON c.tabla = 'appointments' AND c.fila_id = a.id AND c.campo = 'is_out_of_hours'
   SET a.is_out_of_hours = c.valor_antes;
UPDATE doctors d
  JOIN `correccion_sobreturnos_2026_12_07` c
    ON c.tabla = 'doctors' AND c.fila_id = d.id AND c.campo = 'break_duration'
   SET d.break_duration = c.valor_antes;

DROP TABLE `correccion_sobreturnos_2026_12_07`;

SET sql_mode = @saved_sql_mode;
