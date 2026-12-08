-- Migration 50: horarios libres y contador del calendario según la grilla de la configuración,
--               sin que los turnos encajados le saquen lugar a los horarios vecinos.
-- Origen: turnos encajados (2026-12-07). La duración configurada es orientativa: se dan dos o tres
--         turnos en una hora según el criterio del día (ver bitácora, sección 3b). Problemas:
--   - sp_get_free_slots daba un horario por ocupado si algún turno se le superponía con la duración
--     configurada: un turno encajado a las 10:40 (60 min) hacía figurar ocupado el de las 11:00.
--   - El contador del calendario mensual (calculado en la API) restaba un libre por cada turno, no
--     por cada horario ocupado: tres turnos en la hora de las 10 dejaban "1 libre" de 4.
--   - Un horario que empezaba dentro de una pausa (bloque is_break) se ofrecía como libre, y la
--     grilla de sobreturnos ofrecía horarios que empezaban dentro de un bloque de atención.
-- Reglas:
--   - La grilla sale de la configuración (bloques, duración, alineación a la hora; sobreturnos dentro
--     del rango del médico), igual que antes. Los turnos encajados nunca crean horarios libres.
--   - Un horario de la grilla está OCUPADO si un turno activo (no cancelado, suspendido ni ausente)
--     EMPIEZA dentro de él. Es lo mismo que muestra la agenda del día.
--   - Un horario que empieza dentro de una pausa no se ofrece. Un horario de sobreturno que empieza
--     dentro de un bloque (de atención o pausa) no se ofrece.
-- Requiere: migración 49 (is_out_of_hours lo calcula la base). Rollback: 50_free_slots_by_start_rollback.sql
--
-- 1. sp_build_slot_grid(médico, desde, días, con sobreturnos): arma la grilla en temp_all_slots.
-- 2. sp_get_free_slots: misma firma y mismas columnas que antes; usa la grilla y la regla nueva.
-- 3. sp_calendar_stats(médico, año, mes): una fila por día con lo que la API devolvía:
--      total_in / free_in = horarios de atención y cuántos no tienen turno que empiece en ellos;
--      booked_in = turnos activos en horario; total_out / free_out / booked_out = lo mismo para
--      sobreturnos (booked_out = turnos con is_out_of_hours = 1); is_holiday.
-- No modifica datos.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ---------------------------------------------------------------- 1. grilla
DROP PROCEDURE IF EXISTS `sp_build_slot_grid`;
DELIMITER //
CREATE PROCEDURE `sp_build_slot_grid`(
    IN p_doctor_id INT,
    IN p_start_date DATE,
    IN p_days INT,
    IN p_include_out_of_hours TINYINT
)
READS SQL DATA
COMMENT 'Grilla de horarios de la configuración del médico en temp_all_slots (free / break / out_of_hours)'
BEGIN
    DECLARE v_days_counter INT DEFAULT 0;
    DECLARE v_current_date DATE;
    DECLARE v_duration INT;
    DECLARE v_overturn_start TIME;
    DECLARE v_overturn_end TIME;
    DECLARE v_force_alignment TINYINT;
    DECLARE v_current_time TIME;
    DECLARE v_slot_dur INT;
    DECLARE v_day_of_week INT;
    DECLARE v_sched_done INT DEFAULT 0;
    DECLARE v_sched_start TIME;
    DECLARE v_sched_end TIME;
    DECLARE v_sched_is_break TINYINT;
    DECLARE v_sched_force_align TINYINT;

    DECLARE sched_cursor CURSOR FOR
        SELECT start_time, end_time, COALESCE(is_break, 0), COALESCE(force_hour_alignment, 0)
        FROM doctor_schedules
        WHERE doctor_id = p_doctor_id AND day_of_week = v_day_of_week
        ORDER BY start_time;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_sched_done = 1;

    CREATE TEMPORARY TABLE IF NOT EXISTS temp_all_slots (
        slot_date DATE,
        slot_time TIME,
        slot_dur INT,
        slot_status VARCHAR(50),
        is_break TINYINT,
        is_out_of_hours TINYINT
    );
    TRUNCATE temp_all_slots;

    SELECT COALESCE(appointment_duration, 60), COALESCE(overturn_start_time, '08:00:00'),
           COALESCE(overturn_end_time, '21:00:00'), COALESCE(force_hour_alignment, 0)
      INTO v_duration, v_overturn_start, v_overturn_end, v_force_alignment
      FROM doctors WHERE id = p_doctor_id;

    WHILE v_days_counter < p_days DO
        SET v_current_date = p_start_date + INTERVAL v_days_counter DAY;
        SET v_day_of_week = DAYOFWEEK(v_current_date) - 1;

        IF NOT EXISTS (SELECT 1 FROM active_holidays WHERE `date` = v_current_date) THEN
            SET v_sched_done = 0;
            OPEN sched_cursor;
            read_sched: LOOP
                FETCH sched_cursor INTO v_sched_start, v_sched_end, v_sched_is_break, v_sched_force_align;
                IF v_sched_done = 1 THEN
                    LEAVE read_sched;
                END IF;
                SET v_current_time = v_sched_start;
                WHILE v_current_time < v_sched_end DO
                    SET v_slot_dur = v_duration;
                    IF v_sched_force_align = 1 AND (TIME_TO_SEC(v_current_time) % 3600) != 0 THEN
                        SET v_slot_dur = 60 - ((TIME_TO_SEC(v_current_time) % 3600) / 60);
                    END IF;
                    IF TIME_TO_SEC(v_current_time) + (v_slot_dur * 60) > TIME_TO_SEC(v_sched_end) THEN
                        SET v_current_time = v_sched_end;
                    ELSE
                        INSERT INTO temp_all_slots (slot_date, slot_time, slot_dur, slot_status, is_break, is_out_of_hours)
                        VALUES (v_current_date, v_current_time, v_slot_dur,
                                IF(v_sched_is_break = 1, 'break', 'free'), v_sched_is_break, 0);
                        SET v_current_time = ADDTIME(v_current_time, SEC_TO_TIME(v_slot_dur * 60));
                    END IF;
                END WHILE;
            END LOOP;
            CLOSE sched_cursor;

            IF p_include_out_of_hours = 1 THEN
                SET v_current_time = v_overturn_start;
                WHILE v_current_time < v_overturn_end DO
                    SET v_slot_dur = v_duration;
                    IF v_force_alignment = 1 AND (TIME_TO_SEC(v_current_time) % 3600) != 0 THEN
                        SET v_slot_dur = 60 - ((TIME_TO_SEC(v_current_time) % 3600) / 60);
                    END IF;
                    IF TIME_TO_SEC(v_current_time) + (v_slot_dur * 60) > TIME_TO_SEC(v_overturn_end) THEN
                        SET v_current_time = v_overturn_end;
                    ELSE
                        -- Sobreturno solo si no empieza dentro de un bloque (de atención o pausa)
                        IF NOT EXISTS (SELECT 1 FROM doctor_schedules
                                        WHERE doctor_id = p_doctor_id AND day_of_week = v_day_of_week
                                          AND v_current_time >= start_time AND v_current_time < end_time) THEN
                            INSERT INTO temp_all_slots (slot_date, slot_time, slot_dur, slot_status, is_break, is_out_of_hours)
                            VALUES (v_current_date, v_current_time, v_slot_dur, 'out_of_hours', 0, 1);
                        END IF;
                        SET v_current_time = ADDTIME(v_current_time, SEC_TO_TIME(v_slot_dur * 60));
                    END IF;
                END WHILE;
            END IF;
        END IF;
        SET v_days_counter = v_days_counter + 1;
    END WHILE;

    -- Un horario de atención que empieza dentro de una pausa no se ofrece
    UPDATE temp_all_slots ts
       SET ts.slot_status = 'break', ts.is_break = 1
     WHERE ts.slot_status = 'free'
       AND EXISTS (SELECT 1 FROM doctor_schedules s
                    WHERE s.doctor_id = p_doctor_id AND s.is_break = 1
                      AND s.day_of_week = DAYOFWEEK(ts.slot_date) - 1
                      AND ts.slot_time >= s.start_time AND ts.slot_time < s.end_time);
END //
DELIMITER ;

-- ---------------------------------------------------------------- 2. horarios libres
DROP PROCEDURE IF EXISTS `sp_get_free_slots`;
DELIMITER //
CREATE PROCEDURE `sp_get_free_slots`(
    IN p_doctor_id INT,
    IN p_start_date_str VARCHAR(10),
    IN p_days_to_check INT,
    IN p_include_out_of_hours INT
)
READS SQL DATA
COMMENT 'Horarios libres de la grilla: ocupado = un turno activo empieza dentro del horario (migración 50)'
BEGIN
    CALL sp_build_slot_grid(p_doctor_id, STR_TO_DATE(p_start_date_str, '%Y-%m-%d'),
                            GREATEST(COALESCE(p_days_to_check, 30), 90), IF(p_include_out_of_hours = 1, 1, 0));

    SELECT ts.slot_date AS date,
           TIME_FORMAT(ts.slot_time, '%H:%i') AS time,
           CONCAT(ts.slot_date, 'T', ts.slot_time, '-03:00') AS iso,
           ts.is_break,
           ts.is_out_of_hours
      FROM temp_all_slots ts
     WHERE ts.slot_status <> 'break'
       AND NOT EXISTS (
           SELECT 1 FROM appointments a
            WHERE a.doctor_id = p_doctor_id
              AND a.status NOT IN ('cancelled', 'suspended', 'absent')
              AND a.appointment_date >= TIMESTAMP(ts.slot_date, ts.slot_time)
              AND a.appointment_date <  TIMESTAMP(ts.slot_date, ts.slot_time) + INTERVAL ts.slot_dur MINUTE)
     ORDER BY ts.slot_date, ts.slot_time;
END //
DELIMITER ;

-- ---------------------------------------------------------------- 3. contador del calendario
DROP PROCEDURE IF EXISTS `sp_calendar_stats`;
DELIMITER //
CREATE PROCEDURE `sp_calendar_stats`(
    IN p_doctor_id INT,
    IN p_year INT,
    IN p_month INT
)
READS SQL DATA
COMMENT 'Contador del calendario mensual por día: horarios libres según la grilla y turnos (migración 50)'
BEGIN
    DECLARE v_first DATE DEFAULT MAKEDATE(p_year, 1) + INTERVAL (p_month - 1) MONTH;
    DECLARE v_days INT DEFAULT DAY(LAST_DAY(MAKEDATE(p_year, 1) + INTERVAL (p_month - 1) MONTH));

    CALL sp_build_slot_grid(p_doctor_id, v_first, v_days, 1);

    WITH RECURSIVE days AS (
        SELECT v_first AS d
        UNION ALL
        SELECT d + INTERVAL 1 DAY FROM days WHERE d < v_first + INTERVAL (v_days - 1) DAY
    ),
    slots AS (
        SELECT ts.slot_date, ts.is_out_of_hours,
               EXISTS (SELECT 1 FROM appointments a
                        WHERE a.doctor_id = p_doctor_id
                          AND a.status NOT IN ('cancelled', 'suspended', 'absent')
                          AND a.appointment_date >= TIMESTAMP(ts.slot_date, ts.slot_time)
                          AND a.appointment_date <  TIMESTAMP(ts.slot_date, ts.slot_time) + INTERVAL ts.slot_dur MINUTE) AS taken
          FROM temp_all_slots ts
         WHERE ts.slot_status <> 'break'
    ),
    appts AS (
        SELECT DATE(a.appointment_date) AS d,
               SUM(COALESCE(a.is_out_of_hours, 0) = 0) AS booked_in,
               SUM(COALESCE(a.is_out_of_hours, 0) = 1) AS booked_out
          FROM appointments a
         WHERE a.doctor_id = p_doctor_id
           AND a.status NOT IN ('cancelled', 'suspended', 'absent')
           AND a.appointment_date >= v_first
           AND a.appointment_date <  v_first + INTERVAL v_days DAY
         GROUP BY DATE(a.appointment_date)
    )
    SELECT DATE_FORMAT(days.d, '%Y-%m-%d') AS date,
           EXISTS (SELECT 1 FROM active_holidays h WHERE h.`date` = days.d) AS is_holiday,
           COALESCE(SUM(s.is_out_of_hours = 0), 0)                 AS total_in,
           COALESCE(SUM(s.is_out_of_hours = 0 AND NOT s.taken), 0) AS free_in,
           COALESCE(MAX(ap.booked_in), 0)                          AS booked_in,
           COALESCE(SUM(s.is_out_of_hours = 1), 0)                 AS total_out,
           COALESCE(SUM(s.is_out_of_hours = 1 AND NOT s.taken), 0) AS free_out,
           COALESCE(MAX(ap.booked_out), 0)                         AS booked_out
      FROM days
      LEFT JOIN slots s  ON s.slot_date = days.d
      LEFT JOIN appts ap ON ap.d = days.d
     GROUP BY days.d
     ORDER BY days.d;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
