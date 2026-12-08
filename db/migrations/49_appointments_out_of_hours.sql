-- Migration 49: la base decide si un turno es sobreturno (fuera de horario) y valida la
--               configuración de horarios de los médicos.
-- Origen: revisión de horarios (2026-12-07, Claude outputs/revisar_horarios.sh). La marca
--         is_out_of_hours la mandaba la pantalla y no servía: 467 de 477 turnos activos del
--         doctor 10 marcados como sobreturno, 309 de ellos dentro del horario; 4 fuera sin marca.
--         El doctor 14 tenía break_duration = -1.
-- Reglas del consultorio (decididas con la dueña del negocio el 2026-12-07):
--   - Sobreturno = turno que empieza fuera de los bloques de horario del médico, dentro de una
--     pausa o en un feriado.
--   - La duración configurada es orientativa: los turnos se dan según el criterio del día, así que
--     los turnos que se superponen NO se rechazan (sigue valiendo la migración 38: un solo turno
--     activo por médico en el mismo minuto exacto).
-- Requiere: migraciones 38 (active_slot) y 46 (fn_local_today). Rollback: 49_appointments_out_of_hours_rollback.sql
--
-- 1. fn_appointment_out_of_hours(médico, fecha y hora): 1 si es sobreturno, 0 si está en horario.
-- 2. Triggers en appointments (BEFORE INSERT y BEFORE UPDATE): is_out_of_hours siempre lo calcula
--    la base; lo que mande la app se ignora.
-- 3. Triggers en doctor_schedules y active_holidays: si cambia un horario o un feriado, se
--    recalcula la marca de los turnos afectados (horarios: de hoy en adelante; feriados: ese día).
-- 4. Corrección de datos: se recalcula la marca de los turnos de los últimos 90 días y futuros.
--    Los cambios quedan en `correccion_sobreturnos_2026_12_07` (id, marca anterior y nueva).
-- 5. Reglas (CHECK) en la configuración:
--      doctors: appointment_duration > 0, break_duration >= 0, overturn_start_time < overturn_end_time
--      doctor_schedules: day_of_week entre 0 (domingo) y 6 (sábado), end_time > start_time
--    Antes, break_duration negativo pasa a 0 (doctor 14: -1); queda en la misma tabla de corrección.
-- Este archivo corre en el cliente mariadb (autocommit).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ---------------------------------------------------------------- 1. función
DROP FUNCTION IF EXISTS `fn_appointment_out_of_hours`;
DELIMITER //
CREATE FUNCTION `fn_appointment_out_of_hours`(p_doctor_id INT, p_date DATETIME)
RETURNS TINYINT(1)
READS SQL DATA
COMMENT 'Sobreturno: el turno empieza fuera de los bloques del médico, en una pausa o en un feriado'
BEGIN
    IF p_doctor_id IS NULL OR p_date IS NULL THEN
        RETURN 0;
    END IF;
    IF EXISTS (SELECT 1 FROM active_holidays WHERE `date` = DATE(p_date)) THEN
        RETURN 1;
    END IF;
    IF EXISTS (SELECT 1 FROM doctor_schedules
                WHERE doctor_id = p_doctor_id AND is_break = 1
                  AND day_of_week = DAYOFWEEK(p_date) - 1
                  AND TIME(p_date) >= start_time AND TIME(p_date) < end_time) THEN
        RETURN 1;
    END IF;
    RETURN NOT EXISTS (SELECT 1 FROM doctor_schedules
                        WHERE doctor_id = p_doctor_id AND COALESCE(is_break, 0) = 0
                          AND day_of_week = DAYOFWEEK(p_date) - 1
                          AND TIME(p_date) >= start_time AND TIME(p_date) < end_time);
END //
DELIMITER ;

-- ---------------------------------------------------------------- 2. triggers en appointments
DROP TRIGGER IF EXISTS `trg_appointments_out_of_hours_ins`;
DROP TRIGGER IF EXISTS `trg_appointments_out_of_hours_upd`;
DELIMITER //
CREATE TRIGGER `trg_appointments_out_of_hours_ins`
BEFORE INSERT ON `appointments`
FOR EACH ROW
BEGIN
    SET NEW.is_out_of_hours = fn_appointment_out_of_hours(NEW.doctor_id, NEW.appointment_date);
END //
CREATE TRIGGER `trg_appointments_out_of_hours_upd`
BEFORE UPDATE ON `appointments`
FOR EACH ROW
BEGIN
    SET NEW.is_out_of_hours = fn_appointment_out_of_hours(NEW.doctor_id, NEW.appointment_date);
END //
DELIMITER ;

-- ---------------------------------------------------------------- 3. horarios y feriados
-- Recalcula la marca de los turnos de un médico, de un día de la semana, de hoy en adelante.
DROP PROCEDURE IF EXISTS `sp_refresh_out_of_hours`;
DELIMITER //
CREATE PROCEDURE `sp_refresh_out_of_hours`(IN p_doctor_id INT, IN p_day_of_week INT)
MODIFIES SQL DATA
COMMENT 'Recalcula is_out_of_hours de los turnos de hoy en adelante (médico y día de la semana; NULL = todos)'
BEGIN
    UPDATE appointments
       SET is_out_of_hours = fn_appointment_out_of_hours(doctor_id, appointment_date)
     WHERE appointment_date >= fn_local_today()
       AND (p_doctor_id IS NULL OR doctor_id = p_doctor_id)
       AND (p_day_of_week IS NULL OR DAYOFWEEK(appointment_date) - 1 = p_day_of_week);
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_ins`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_upd`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_refresh_del`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_ins`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_upd`;
DROP TRIGGER IF EXISTS `trg_active_holidays_refresh_del`;
DELIMITER //
CREATE TRIGGER `trg_doctor_schedules_refresh_ins`
AFTER INSERT ON `doctor_schedules`
FOR EACH ROW
BEGIN
    CALL sp_refresh_out_of_hours(NEW.doctor_id, NEW.day_of_week);
END //
CREATE TRIGGER `trg_doctor_schedules_refresh_upd`
AFTER UPDATE ON `doctor_schedules`
FOR EACH ROW
BEGIN
    CALL sp_refresh_out_of_hours(OLD.doctor_id, OLD.day_of_week);
    IF NOT (NEW.doctor_id <=> OLD.doctor_id AND NEW.day_of_week <=> OLD.day_of_week) THEN
        CALL sp_refresh_out_of_hours(NEW.doctor_id, NEW.day_of_week);
    END IF;
END //
CREATE TRIGGER `trg_doctor_schedules_refresh_del`
AFTER DELETE ON `doctor_schedules`
FOR EACH ROW
BEGIN
    CALL sp_refresh_out_of_hours(OLD.doctor_id, OLD.day_of_week);
END //
CREATE TRIGGER `trg_active_holidays_refresh_ins`
AFTER INSERT ON `active_holidays`
FOR EACH ROW
BEGIN
    UPDATE appointments SET is_out_of_hours = fn_appointment_out_of_hours(doctor_id, appointment_date)
     WHERE appointment_date >= NEW.`date` AND appointment_date < NEW.`date` + INTERVAL 1 DAY;
END //
CREATE TRIGGER `trg_active_holidays_refresh_upd`
AFTER UPDATE ON `active_holidays`
FOR EACH ROW
BEGIN
    UPDATE appointments SET is_out_of_hours = fn_appointment_out_of_hours(doctor_id, appointment_date)
     WHERE (appointment_date >= OLD.`date` AND appointment_date < OLD.`date` + INTERVAL 1 DAY)
        OR (appointment_date >= NEW.`date` AND appointment_date < NEW.`date` + INTERVAL 1 DAY);
END //
CREATE TRIGGER `trg_active_holidays_refresh_del`
AFTER DELETE ON `active_holidays`
FOR EACH ROW
BEGIN
    UPDATE appointments SET is_out_of_hours = fn_appointment_out_of_hours(doctor_id, appointment_date)
     WHERE appointment_date >= OLD.`date` AND appointment_date < OLD.`date` + INTERVAL 1 DAY;
END //
DELIMITER ;

-- ---------------------------------------------------------------- 4. corrección de datos
CREATE TABLE IF NOT EXISTS `correccion_sobreturnos_2026_12_07` (
    `tabla`        VARCHAR(30) NOT NULL,
    `fila_id`      INT NOT NULL,
    `campo`        VARCHAR(40) NOT NULL,
    `valor_antes`  VARCHAR(20) NULL,
    `valor_nuevo`  VARCHAR(20) NULL,
    `corregido_at` DATETIME NOT NULL,
    PRIMARY KEY (`tabla`, `fila_id`, `campo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO `correccion_sobreturnos_2026_12_07`
SELECT 'appointments', a.id, 'is_out_of_hours', a.is_out_of_hours, x.nuevo, NOW()
  FROM appointments a
  JOIN (SELECT id, fn_appointment_out_of_hours(doctor_id, appointment_date) AS nuevo
          FROM appointments WHERE appointment_date >= fn_local_today() - INTERVAL 90 DAY) x ON x.id = a.id
 WHERE NOT (a.is_out_of_hours <=> x.nuevo);

-- El trigger BEFORE UPDATE recalcula la marca; también corre el de estado de pago (41), que no
-- cambia nada porque status y confirmed_at no cambian.
UPDATE appointments a
  JOIN `correccion_sobreturnos_2026_12_07` c
    ON c.tabla = 'appointments' AND c.fila_id = a.id AND c.campo = 'is_out_of_hours'
   SET a.is_out_of_hours = c.valor_nuevo;

INSERT IGNORE INTO `correccion_sobreturnos_2026_12_07`
SELECT 'doctors', id, 'break_duration', break_duration, '0', NOW()
  FROM doctors WHERE break_duration < 0;
UPDATE doctors SET break_duration = 0 WHERE break_duration < 0;

-- ---------------------------------------------------------------- 5. reglas
ALTER TABLE `doctors`
  ADD CONSTRAINT `chk_doctors_appointment_duration` CHECK (`appointment_duration` IS NULL OR `appointment_duration` > 0),
  ADD CONSTRAINT `chk_doctors_break_duration`       CHECK (`break_duration` IS NULL OR `break_duration` >= 0),
  ADD CONSTRAINT `chk_doctors_overturn_range`       CHECK (`overturn_start_time` IS NULL OR `overturn_end_time` IS NULL
                                                           OR `overturn_start_time` < `overturn_end_time`);

ALTER TABLE `doctor_schedules`
  ADD CONSTRAINT `chk_doctor_schedules_day`   CHECK (`day_of_week` BETWEEN 0 AND 6),
  ADD CONSTRAINT `chk_doctor_schedules_range` CHECK (`end_time` > `start_time`);

SET sql_mode = @saved_sql_mode;
