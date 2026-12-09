-- Migration 54: recalcular las deudas de un turno cuando cambia su tipo (presencial / virtual) o su médico.
-- Origen: revisión de precios 2026-12-08. Requiere: 53. Rollback: 54_reprice_appointment_rollback.sql
--
-- sp_reprice_appointment(turno, OUT resultado): vuelve a generar las deudas del turno con el precio y el
-- reparto de hoy (sp_generate_appointment_debt). Solo si nada de lo cobrado lo impide:
--   - todo lo del turno está pendiente, o es pago de un pagador con cobertura (vuelve a su saldo y se
--     vuelve a imputar, como al anular);
--   - si el paciente ya pagó algo, o el turno está bonificado o cobrado por una institución sin
--     cobertura, no toca nada y lo informa: eso se ajusta a mano.
-- Usa cobertura si el turno ya tenía parte de un pagador (si se dio como particular, sigue particular).
-- Revisa todo ANTES de modificar: si no puede, sale sin cambios (no usa SIGNAL, para que un cambio
-- masivo de tipo siga con los demás turnos). No abre ni cierra transacción.
-- Resultados: 'recalculado', 'sin_cobros', 'cancelado', 'con_pagos', 'no_existe'.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_reprice_appointment`;
DELIMITER //
CREATE PROCEDURE `sp_reprice_appointment`(IN p_appointment_id INT, OUT p_result VARCHAR(20))
    MODIFIES SQL DATA
BEGIN
    DECLARE v_status VARCHAR(20);
    DECLARE v_use_coverage TINYINT DEFAULT 0;

    SELECT status INTO v_status FROM appointments WHERE id = p_appointment_id FOR UPDATE;
    IF v_status IS NULL THEN
        SET p_result = 'no_existe';
    ELSEIF v_status IN ('cancelled', 'absent', 'suspended') THEN
        SET p_result = 'cancelado';
    ELSEIF NOT EXISTS (SELECT 1 FROM transactions
                        WHERE appointment_id = p_appointment_id AND status <> 'void'
                          AND COALESCE(is_withdrawal, 0) = 0) THEN
        SET p_result = 'sin_cobros';
    ELSEIF EXISTS (SELECT 1 FROM transactions
                    WHERE appointment_id = p_appointment_id AND status <> 'void'
                      AND NOT (status = 'pending' OR (status = 'paid' AND coverage_id IS NOT NULL))) THEN
        SET p_result = 'con_pagos';
    ELSE
        SET v_use_coverage = EXISTS (SELECT 1 FROM transactions
                                      WHERE appointment_id = p_appointment_id AND status IN ('paid', 'pending')
                                        AND (institution_id IS NOT NULL OR coverage_id IS NOT NULL));
        CALL sp_annul_appointment_coverage(p_appointment_id);
        DELETE FROM transactions WHERE appointment_id = p_appointment_id AND status = 'pending';
        CALL sp_generate_appointment_debt(p_appointment_id, v_use_coverage);
        SET p_result = 'recalculado';
    END IF;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
