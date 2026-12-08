-- Rollback de la migración 50: vuelve sp_get_free_slots a la versión anterior (horario ocupado si
-- un turno se le superpone con la duración configurada) y borra sp_build_slot_grid y
-- sp_calendar_stats. La API vuelve a necesitar su cálculo propio del contador mensual.

DROP PROCEDURE IF EXISTS `sp_calendar_stats`;
DROP PROCEDURE IF EXISTS `sp_get_free_slots`;
DELIMITER //
CREATE PROCEDURE `sp_get_free_slots`(
    IN p_doctor_id INT,
    IN p_start_date_str VARCHAR(10),
    IN p_days_to_check INT,
    IN p_include_out_of_hours INT
)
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
    DECLARE v_is_holiday TINYINT;
    DECLARE v_sched_done INT DEFAULT 0;
    DECLARE v_sched_start TIME;
    DECLARE v_sched_end TIME;
    DECLARE v_sched_is_break TINYINT;
    DECLARE v_sched_force_align TINYINT;
    DECLARE v_effective_days INT;

    DECLARE sched_cursor CURSOR FOR
        SELECT start_time, end_time, is_break, COALESCE(force_hour_alignment, 0)
        FROM doctor_schedules
        WHERE doctor_id = p_doctor_id AND day_of_week = v_day_of_week
        ORDER BY start_time;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_sched_done = 1;

    SET v_effective_days = GREATEST(COALESCE(p_days_to_check, 30), 90);

    CREATE TEMPORARY TABLE IF NOT EXISTS temp_all_slots (
        slot_date DATE,
        slot_time TIME,
        slot_dur INT,
        slot_status VARCHAR(50),
        is_break TINYINT,
        is_out_of_hours TINYINT
    );
    TRUNCATE temp_all_slots;

    SELECT 
        COALESCE(appointment_duration, 60), 
        COALESCE(overturn_start_time, '08:00:00'), 
        COALESCE(overturn_end_time, '21:00:00'),
        COALESCE(force_hour_alignment, 0)
    INTO 
        v_duration, 
        v_overturn_start, 
        v_overturn_end,
        v_force_alignment
    FROM doctors 
    WHERE id = p_doctor_id;

    WHILE v_days_counter < v_effective_days DO
        SET v_current_date = DATE_ADD(STR_TO_DATE(p_start_date_str, '%Y-%m-%d'), INTERVAL v_days_counter DAY);
        SET v_day_of_week = DAYOFWEEK(v_current_date) - 1;

        SELECT COUNT(*) INTO v_is_holiday FROM active_holidays WHERE date = v_current_date;

        IF v_is_holiday = 0 THEN
            SET v_sched_done = 0;
            OPEN sched_cursor;
            read_sched_loop_free: LOOP
                FETCH sched_cursor INTO v_sched_start, v_sched_end, v_sched_is_break, v_sched_force_align;
                IF v_sched_done = 1 THEN
                    LEAVE read_sched_loop_free;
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
                        VALUES (v_current_date, v_current_time, v_slot_dur, CASE WHEN v_sched_is_break = 1 THEN 'break' ELSE 'free' END, CASE WHEN v_sched_is_break = 1 THEN 1 ELSE 0 END, 0);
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
                        BEGIN
                            DECLARE v_slot_exists INT DEFAULT 0;
                            SELECT COUNT(*) INTO v_slot_exists FROM temp_all_slots WHERE slot_date = v_current_date AND slot_time = v_current_time;
                            IF v_slot_exists = 0 THEN
                                INSERT INTO temp_all_slots (slot_date, slot_time, slot_dur, slot_status, is_break, is_out_of_hours)
                                VALUES (v_current_date, v_current_time, v_slot_dur, 'out_of_hours', 0, 1);
                            END IF;
                        END;
                        SET v_current_time = ADDTIME(v_current_time, SEC_TO_TIME(v_slot_dur * 60));
                    END IF;
                END WHILE;
            END IF;
        END IF;

        SET v_days_counter = v_days_counter + 1;
    END WHILE;

    SELECT 
        ts.slot_date as date,
        TIME_FORMAT(ts.slot_time, '%H:%i') as time,
        CONCAT(ts.slot_date, 'T', ts.slot_time, '-03:00') as iso,
        ts.is_break,
        ts.is_out_of_hours
    FROM temp_all_slots ts
    WHERE ts.slot_status != 'break'
      AND NOT EXISTS (
          SELECT 1 FROM appointments a
          WHERE a.doctor_id = p_doctor_id
            AND DATE(a.appointment_date) = ts.slot_date
            AND a.status NOT IN ('cancelled', 'suspended', 'absent')
            AND ts.slot_time < ADDTIME(TIME(a.appointment_date), SEC_TO_TIME(COALESCE(a.duration, v_duration) * 60))
            AND ADDTIME(ts.slot_time, SEC_TO_TIME(COALESCE(ts.slot_dur, v_duration) * 60)) > TIME(a.appointment_date)
      )
    ORDER BY ts.slot_date, ts.slot_time;
END //
DELIMITER ;
DROP PROCEDURE IF EXISTS `sp_build_slot_grid`;
