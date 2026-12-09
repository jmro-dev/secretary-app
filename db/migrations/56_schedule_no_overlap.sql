-- Migration 56: dos bloques de atención del mismo médico y el mismo día no se pueden pisar.
-- Origen: revisión de horarios 2026-12-09. Requiere: 49. Rollback: 56_schedule_no_overlap_rollback.sql
--
-- Antes, dos bloques superpuestos se guardaban y la grilla ofrecía ese horario dos veces.
-- Los descansos (is_break = 1) sí pueden caer dentro de un bloque: no se controlan.
-- Solo controla la CONFIGURACIÓN de horarios. Los turnos se siguen pudiendo superponer (regla de CIMA).
-- Bloques que se tocan (uno termina 12:00 y otro empieza 12:00) no se pisan.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_check_schedule_overlap`;
DELIMITER //
CREATE PROCEDURE `sp_check_schedule_overlap`(
    IN p_id INT, IN p_doctor_id INT, IN p_day INT, IN p_start TIME, IN p_end TIME, IN p_is_break TINYINT)
    READS SQL DATA
BEGIN
    DECLARE v_other_start TIME;
    DECLARE v_other_end TIME;
    DECLARE v_msg VARCHAR(200);

    IF COALESCE(p_is_break, 0) = 0 THEN
        SELECT s.start_time, s.end_time INTO v_other_start, v_other_end
          FROM doctor_schedules s
         WHERE s.doctor_id = p_doctor_id AND s.day_of_week = p_day AND COALESCE(s.is_break, 0) = 0
           AND s.id <> COALESCE(p_id, 0)
           AND s.start_time < p_end AND p_start < s.end_time
         LIMIT 1;
        IF v_other_start IS NOT NULL THEN
            SET v_msg = CONCAT('Dos bloques del ',
                ELT(p_day + 1, 'domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'),
                ' se pisan: ', TIME_FORMAT(p_start, '%H:%i'), '-', TIME_FORMAT(p_end, '%H:%i'), ' y ',
                TIME_FORMAT(v_other_start, '%H:%i'), '-', TIME_FORMAT(v_other_end, '%H:%i'),
                '. Uní los bloques o corregí los horarios.');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
    END IF;
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_doctor_schedules_no_overlap_ins`;
DELIMITER //
CREATE TRIGGER `trg_doctor_schedules_no_overlap_ins` BEFORE INSERT ON `doctor_schedules`
FOR EACH ROW
BEGIN
    CALL sp_check_schedule_overlap(NULL, NEW.doctor_id, NEW.day_of_week, NEW.start_time, NEW.end_time, NEW.is_break);
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_doctor_schedules_no_overlap_upd`;
DELIMITER //
CREATE TRIGGER `trg_doctor_schedules_no_overlap_upd` BEFORE UPDATE ON `doctor_schedules`
FOR EACH ROW
BEGIN
    CALL sp_check_schedule_overlap(OLD.id, NEW.doctor_id, NEW.day_of_week, NEW.start_time, NEW.end_time, NEW.is_break);
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
