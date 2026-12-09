-- Migration 55: borrar un paciente lo decide y lo hace la base.
-- Origen: revisión 2026-12-09 (borrar un paciente desataba sus cobros y fallaba si tenía cobertura).
-- Requiere: 52 (patient_coverages). Rollback: 55_patient_delete_rollback.sql
--
-- Regla: un paciente con historia de plata NO se borra (para no perder a quién pertenece esa plata).
--   Historia de plata = algún cobro no anulado suyo: por su usuario, por sus turnos, por sus pedidos
--   o por sus coberturas.
-- fn_patient_money_history(paciente): cuántos cobros no anulados tiene (0 = se puede borrar).
-- sp_delete_patient(paciente): si tiene historia de plata, SIGNAL con el motivo y no toca nada.
--   Si no, borra todo lo suyo en orden (coberturas, teléfonos, pedidos, turnos, archivos, ficha y
--   usuario). Los cobros ANULADOS que lo nombran quedan, sin el vínculo.
--   La copia a la papelera la guarda la API antes de llamar, en la misma transacción.
-- Ninguno abre ni cierra transacción.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP FUNCTION IF EXISTS `fn_patient_money_history`;
DELIMITER //
CREATE FUNCTION `fn_patient_money_history`(p_patient_id INT) RETURNS INT
    READS SQL DATA
BEGIN
    RETURN (
        SELECT COUNT(*) FROM transactions t
         WHERE t.status <> 'void'
           AND (   t.related_user_id = (SELECT user_id FROM patients WHERE id = p_patient_id)
                OR t.appointment_id IN (SELECT id FROM appointments WHERE patient_id = p_patient_id)
                OR t.request_id IN (SELECT id FROM medical_requests WHERE patient_id = p_patient_id)
                OR t.coverage_id IN (SELECT id FROM patient_coverages WHERE patient_id = p_patient_id)));
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_delete_patient`;
DELIMITER //
CREATE PROCEDURE `sp_delete_patient`(IN p_patient_id INT)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_user INT;
    DECLARE v_found INT DEFAULT 0;

    SELECT COUNT(*), MAX(user_id) INTO v_found, v_user FROM patients WHERE id = p_patient_id FOR UPDATE;
    IF v_found = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El paciente no existe.';
    END IF;
    IF fn_patient_money_history(p_patient_id) > 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
            'Este paciente tiene cobros, deudas o pagos de cobertura: no se puede borrar, para no perder a quién pertenece esa plata.';
    END IF;

    -- Cobros anulados que lo nombran: quedan, sin el vínculo
    UPDATE transactions SET appointment_id = NULL
     WHERE appointment_id IN (SELECT id FROM appointments WHERE patient_id = p_patient_id);
    UPDATE transactions SET request_id = NULL
     WHERE request_id IN (SELECT id FROM medical_requests WHERE patient_id = p_patient_id);
    UPDATE transactions SET coverage_id = NULL
     WHERE coverage_id IN (SELECT id FROM patient_coverages WHERE patient_id = p_patient_id);
    IF v_user IS NOT NULL THEN
        UPDATE transactions SET related_user_id = NULL WHERE related_user_id = v_user;
    END IF;

    DELETE FROM patient_coverages WHERE patient_id = p_patient_id;
    DELETE FROM phone_numbers WHERE entity_type = 'patient' AND entity_id = p_patient_id;
    UPDATE overwritten_reservations SET patient_id = NULL WHERE patient_id = p_patient_id;
    DELETE FROM medical_requests WHERE patient_id = p_patient_id;   -- items en cascada
    DELETE FROM appointments WHERE patient_id = p_patient_id;       -- recetas y licencias en cascada
    DELETE FROM patient_files WHERE patient_id = p_patient_id;
    DELETE FROM patients WHERE id = p_patient_id;                   -- medicación, médicos y accesos en cascada
    IF v_user IS NOT NULL THEN
        DELETE FROM users WHERE id = v_user AND role = 'patient';
    END IF;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
