-- Migration 57: unir dos fichas de paciente duplicadas (la misma persona cargada dos veces).
-- Origen: auditoría de integridad 2026-12-09 (4 pares con el mismo DNI). Requiere: 55. Rollback: 57_merge_patients_rollback.sql
--
-- sp_merge_patients(p_keep, p_drop): todo lo de la ficha p_drop pasa a p_keep y p_drop se borra.
--   - Se mueve TODO lo que apunta a la ficha o a su usuario: lo busca en las FKs de la base
--     (turnos, cobros, pedidos, coberturas, archivos, medicación, mensajes, etc.), así una tabla nueva
--     con FK también se mueve. Además lo que apunta sin FK: teléfonos, revisiones, turnos borrados.
--   - Médicos asignados: se suman sin repetir.
--   - Datos de la ficha que quedan: si un campo está vacío (NULL) en p_keep, se completa con el de p_drop.
--   - Revisiones abiertas de p_drop se descartan (se recalculan solas).
--   - Al final se borra la ficha p_drop y su usuario.
-- No cambia montos ni estados de cobros: solo de quién son.
-- Nota: al mover turnos, el trigger de "fuera de horario" los vuelve a clasificar (solo afecta lo que se muestra).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_merge_patients`;
DELIMITER //
CREATE PROCEDURE `sp_merge_patients`(IN p_keep INT, IN p_drop INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_keep_user INT;
    DECLARE v_drop_user INT;
    DECLARE v_keep_role VARCHAR(20);
    DECLARE v_drop_role VARCHAR(20);
    DECLARE v_tab VARCHAR(64);
    DECLARE v_col VARCHAR(64);
    DECLARE v_ref VARCHAR(64);
    DECLARE v_moved INT DEFAULT 0;
    DECLARE done INT DEFAULT FALSE;
    DECLARE cur_refs CURSOR FOR
        SELECT k.table_name, k.column_name, k.referenced_table_name
          FROM information_schema.key_column_usage k
          JOIN information_schema.tables t ON t.table_schema = k.table_schema AND t.table_name = k.table_name AND t.table_type = 'BASE TABLE'
         WHERE k.table_schema = DATABASE()
           AND k.referenced_table_name IN ('patients', 'users') AND k.referenced_column_name = 'id'
           -- la ficha y las fichas de personal no se mueven; los médicos asignados van aparte
           AND NOT (k.table_name IN ('patients', 'doctors', 'secretaries') AND k.column_name = 'user_id')
           AND k.table_name <> 'patient_doctors'
         ORDER BY k.table_name, k.column_name;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    IF p_keep IS NULL OR p_drop IS NULL OR p_keep = p_drop THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí dos fichas de paciente distintas.';
    END IF;
    SELECT p.user_id, u.role INTO v_keep_user, v_keep_role FROM patients p JOIN users u ON u.id = p.user_id WHERE p.id = p_keep FOR UPDATE;
    SELECT p.user_id, u.role INTO v_drop_user, v_drop_role FROM patients p JOIN users u ON u.id = p.user_id WHERE p.id = p_drop FOR UPDATE;
    IF v_keep_user IS NULL OR v_drop_user IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Alguna de las dos fichas no existe.';
    END IF;
    IF v_keep_role <> 'patient' OR v_drop_role <> 'patient' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Solo se unen fichas de pacientes.';
    END IF;

    -- 1. Todo lo que apunta (con FK) a la ficha o al usuario de p_drop
    OPEN cur_refs;
    refs: LOOP
        FETCH cur_refs INTO v_tab, v_col, v_ref;
        IF done THEN LEAVE refs; END IF;
        SET @merge_sql = CONCAT('UPDATE `', v_tab, '` SET `', v_col, '` = ? WHERE `', v_col, '` = ?');
        SET @merge_to = IF(v_ref = 'patients', p_keep, v_keep_user);
        SET @merge_from = IF(v_ref = 'patients', p_drop, v_drop_user);
        PREPARE st FROM @merge_sql;
        EXECUTE st USING @merge_to, @merge_from;
        SET v_moved = v_moved + ROW_COUNT();
        DEALLOCATE PREPARE st;
    END LOOP;
    CLOSE cur_refs;

    -- 2. Médicos asignados, sin repetir
    INSERT IGNORE INTO patient_doctors (patient_id, doctor_id)
        SELECT p_keep, doctor_id FROM patient_doctors WHERE patient_id = p_drop;
    DELETE FROM patient_doctors WHERE patient_id = p_drop;

    -- 3. Lo que apunta sin FK
    UPDATE phone_numbers SET entity_id = p_keep WHERE entity_type = 'patient' AND entity_id = p_drop;
    DELETE FROM pending_reviews WHERE entity_type = 'patient' AND entity_id = p_drop AND resolved_at IS NULL;
    UPDATE pending_reviews SET entity_id = p_keep WHERE entity_type = 'patient' AND entity_id = p_drop;
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'deleted_appointments' AND column_name = 'patient_id') THEN
        UPDATE deleted_appointments SET patient_id = p_keep WHERE patient_id = p_drop;
    END IF;

    -- 4. Campos vacíos de la ficha que queda, completados con los de la otra
    SELECT GROUP_CONCAT(CONCAT('k.`', column_name, '` = COALESCE(k.`', column_name, '`, d.`', column_name, '`)') SEPARATOR ', ')
      INTO @merge_fill
      FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'patients'
       AND column_name NOT IN ('id', 'user_id') AND COALESCE(generation_expression, '') = '' AND extra NOT LIKE '%GENERATED%';
    IF @merge_fill IS NOT NULL THEN
        SET @merge_sql = CONCAT('UPDATE patients k JOIN patients d ON d.id = ? SET ', @merge_fill, ' WHERE k.id = ?');
        SET @merge_from = p_drop;
        SET @merge_to = p_keep;
        PREPARE st FROM @merge_sql;
        EXECUTE st USING @merge_from, @merge_to;
        DEALLOCATE PREPARE st;
    END IF;

    -- 5. Se borra la ficha duplicada y su usuario (ya no tienen nada colgando)
    DELETE FROM patients WHERE id = p_drop;
    DELETE FROM users WHERE id = v_drop_user;

    SELECT p_keep AS ficha_que_queda, p_drop AS ficha_borrada, v_moved AS filas_movidas;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
