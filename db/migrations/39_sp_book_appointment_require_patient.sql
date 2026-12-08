-- Migration 39: sp_book_appointment exige paciente y traduce el duplicado de la 38
-- Origen: auditoría producción 2026-12-07 (67 turnos con patient_id NULL, borrados ese día).
-- Base: definición de producción de sp_book_appointment al 2026-12-07 (idéntica a db/schema/01-schema.sql).
-- Rollback: 39_sp_book_appointment_require_patient_rollback.sql (restaura esa definición).
--
-- Cambios (marcados [39]):
--   1. Si p_patient_id es NULL o no existe en patients -> SIGNAL 'patient_required' (no inserta nada).
--   2. Si el INSERT choca con uq_appointments_doctor_active_slot (migración 38) -> SIGNAL 'slot_already_taken',
--      el mismo mensaje que la app ya convierte en "Ya existe un turno confirmado en este horario".
-- El resto del procedimiento (precio, transacciones, estado de pago) no cambia.
-- Requiere la 38 aplicada antes (sin ella, el handler 1062 no se dispara nunca, pero no rompe nada).
-- Nota app: 'patient_required' hoy llega a la API como error 500; conviene mapearlo a 400.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';
DROP PROCEDURE IF EXISTS `sp_book_appointment`;
DELIMITER //
CREATE PROCEDURE `sp_book_appointment`(
    IN p_patient_id INT,
    IN p_doctor_id INT,
    IN p_appointment_date DATETIME,
    IN p_reason VARCHAR(255),
    IN p_is_out_of_hours TINYINT,
    IN p_type ENUM('consultation', 'virtual'),
    IN p_institution_id INT,
    IN p_bonified TINYINT,
    IN p_created_by INT,
    OUT p_appointment_id INT
)
BEGIN
    DECLARE v_existing_active INT DEFAULT 0;
    -- [39] Si el índice único de la migración 38 rechaza el INSERT (reserva simultánea),
    -- devolver el mismo error que ya entiende la app.
    DECLARE EXIT HANDLER FOR 1062
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'slot_already_taken';

    -- [39] Exigir un paciente existente: sin esto se creaban turnos con patient_id NULL.
    IF p_patient_id IS NULL OR NOT EXISTS (SELECT 1 FROM patients WHERE id = p_patient_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'patient_required';
    END IF;
    
    
    SELECT COUNT(*) INTO v_existing_active
    FROM appointments
    WHERE doctor_id = p_doctor_id 
      AND appointment_date = p_appointment_date
      AND status NOT IN ('cancelled', 'absent', 'suspended', 'reserved');
    
    IF v_existing_active > 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'slot_already_taken';
    END IF;

    
    INSERT INTO appointments (
        patient_id, doctor_id, appointment_date, reason, 
        is_out_of_hours, type, status, institution_id, bonified, created_at
    ) VALUES (
        p_patient_id, p_doctor_id, p_appointment_date, p_reason, 
        p_is_out_of_hours, p_type, 'pending', p_institution_id, p_bonified, NOW()
    );
    
    SET p_appointment_id = LAST_INSERT_ID();

    
    IF p_bonified = 1 THEN
        INSERT INTO transactions (
            type, amount, description, related_user_id, doctor_id, 
            institution_id, method, status, appointment_id, transaction_date
        ) VALUES (
            'income', 0, CONCAT(p_reason, ' (Bonificado)'), 
            (SELECT user_id FROM patients WHERE id = p_patient_id),
            p_doctor_id, p_institution_id, 'bonified', 'paid', p_appointment_id, p_appointment_date
        );
        
        UPDATE appointments SET cost = 0.00 WHERE id = p_appointment_id;
    ELSE
        BEGIN
            DECLARE v_patient_price DECIMAL(15,2);
            DECLARE v_base_price DECIMAL(15,2);
            DECLARE v_inst_share DECIMAL(15,2) DEFAULT 0;
            DECLARE v_pat_user_id INT;
            
            SELECT user_id INTO v_pat_user_id FROM patients WHERE id = p_patient_id;
            
            
            SET v_patient_price = fn_calculate_service_price(p_doctor_id, p_patient_id, 'consultation', p_institution_id);
            
            
            IF p_institution_id IS NOT NULL THEN
                SELECT COALESCE(base_price, 0) INTO v_base_price FROM institutions WHERE id = p_institution_id;
                IF v_base_price > v_patient_price THEN
                    SET v_inst_share = v_base_price - v_patient_price;
                END IF;
            END IF;

            
            INSERT INTO transactions (
                type, amount, description, related_user_id, doctor_id, 
                institution_id, method, status, appointment_id, transaction_date
            ) VALUES (
                'income', v_patient_price, p_reason, v_pat_user_id,
                p_doctor_id, p_institution_id, 'on_account', 'pending', p_appointment_id, p_appointment_date
            );
            
            
            IF v_inst_share > 0 THEN
                INSERT INTO transactions (
                    type, amount, description, related_user_id, doctor_id, 
                    institution_id, method, status, appointment_id, transaction_date
                ) VALUES (
                    'income', v_inst_share, CONCAT(p_reason, ' (Inst. Share)'), v_pat_user_id,
                    p_doctor_id, p_institution_id, 'on_account', 'pending', p_appointment_id, p_appointment_date
                );
            END IF;

            
            UPDATE appointments SET cost = v_patient_price + v_inst_share WHERE id = p_appointment_id;
        END;
    END IF;

    
    CALL sp_sync_appointment_payment_status(p_appointment_id);
END //
DELIMITER ;
SET sql_mode = @saved_sql_mode;
