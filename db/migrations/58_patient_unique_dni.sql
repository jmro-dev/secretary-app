-- Migration 58: no se pueden cargar dos pacientes con el mismo DNI.
-- Origen: auditoría de integridad 2026-12-09 (4 personas cargadas dos veces, unidas con la 57). Requiere: 57.
-- Rollback: 58_patient_unique_dni_rollback.sql
--
-- El DNI se compara sin puntos ni espacios ("44.165.869" = "44165869"). Vacío o "0" no cuenta.
-- Al crear o editar un paciente con un DNI que ya tiene otra ficha, la base lo rechaza y dice el número
-- de la otra ficha (no el nombre: el alta de pacientes también es pública).
-- Se hace con triggers y no con una columna generada + índice único para no agregar columnas a patients
-- (varias pantallas mandan la ficha entera al guardar).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP FUNCTION IF EXISTS `fn_normalize_dni`;
DELIMITER //
CREATE FUNCTION `fn_normalize_dni`(p_dni VARCHAR(50)) RETURNS VARCHAR(50)
    DETERMINISTIC NO SQL
BEGIN
    DECLARE v VARCHAR(50) DEFAULT REPLACE(REPLACE(REPLACE(TRIM(COALESCE(p_dni, '')), '.', ''), ' ', ''), '-', '');
    RETURN IF(v IN ('', '0'), NULL, v);
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_check_patient_dni`;
DELIMITER //
CREATE PROCEDURE `sp_check_patient_dni`(IN p_id INT, IN p_dni VARCHAR(50))
    READS SQL DATA
BEGIN
    DECLARE v_dni VARCHAR(50) DEFAULT fn_normalize_dni(p_dni);
    DECLARE v_other INT DEFAULT NULL;
    DECLARE v_msg VARCHAR(255);
    IF v_dni IS NOT NULL THEN
        SELECT p.id INTO v_other FROM patients p
         WHERE p.id <> COALESCE(p_id, 0) AND fn_normalize_dni(p.dni) = v_dni
         LIMIT 1;
        IF v_other IS NOT NULL THEN
            SET v_msg = CONCAT('Ya hay un paciente con el DNI ', v_dni, ' (ficha ', v_other,
                               '). Buscalo en Pacientes en vez de cargarlo de nuevo.');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
    END IF;
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_patients_unique_dni_ins`;
DELIMITER //
CREATE TRIGGER `trg_patients_unique_dni_ins` BEFORE INSERT ON `patients`
FOR EACH ROW
BEGIN
    CALL sp_check_patient_dni(NULL, NEW.dni);
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_patients_unique_dni_upd`;
DELIMITER //
CREATE TRIGGER `trg_patients_unique_dni_upd` BEFORE UPDATE ON `patients`
FOR EACH ROW
BEGIN
    -- Solo si cambia el DNI: así no se traba editar otra cosa de una ficha vieja.
    IF NOT (fn_normalize_dni(NEW.dni) <=> fn_normalize_dni(OLD.dni)) THEN
        CALL sp_check_patient_dni(OLD.id, NEW.dni);
    END IF;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
