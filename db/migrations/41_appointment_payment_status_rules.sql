-- Migration 41: estado de pago del turno según si se atendió, no según el costo
-- Origen: revisión de cobros en producción 2026-12-07. Reglas acordadas con el consultorio.
-- Rollback: 41_appointment_payment_status_rules_rollback.sql
--
-- Problema: sp_sync_appointment_payment_status comparaba lo pagado contra appointments.cost, que en
-- casi todos los turnos es 0 (el cobro real está en transactions). Un turno recién reservado con su
-- cobro "a cuenta" quedaba como 'debt' aunque el paciente no se hubiera atendido, y un monto 0 se
-- tomaba como bonificado.
--
-- Requiere: migración 40 (estado 'no_charge').
--
-- Reglas (no usan appointments.cost). "Libre" = cancelado, suspendido o ausente sin confirmar:
--   ya figura 'paid'                                     -> paid ("si están pagados, están pagados")
--   sin transacciones                                    -> no_charge si libre, si no pending
--   todas con method='bonified'                          -> paid
--   algo pagado y nada pendiente                         -> paid
--   algo pagado y algo pendiente                         -> partial
--   nada pagado y algo pendiente:
--       atendido (arrived/completed)                     -> debt
--       confirmó y no vino (absent con confirmed_at)     -> debt
--       libre                                            -> no_charge
--       reservado, confirmado, reprogramado              -> pending
--   resto (montos en 0 sin bonificar, etc.)              -> no_charge si libre, si no pending
-- is_paid = 1 solo si el resultado es 'paid'.
-- Lo pagado no baja solo: si se borra o anula un cobro pagado, el estado se corrige a mano
-- (o desde la cola de revisión, migración 42).
--
-- Objetos:
--   1. fn_appointment_payment_status(id, status, confirmed_at, estado_actual): calcula leyendo transactions.
--   2. sp_sync_appointment_payment_status: misma firma, ahora usa la función. La siguen llamando los
--      triggers de transactions, sp_book_appointment, proc_pay_patient_debt y la API (financeService).
--   3. trg_appointment_payment_status_on_change (BEFORE UPDATE en appointments): si cambia status o
--      confirmed_at, recalcula payment_status/is_paid en la misma fila (sin UPDATE extra).
-- NO recalcula los turnos existentes: eso lo hace un script aparte, con vista previa.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP FUNCTION IF EXISTS `fn_appointment_payment_status`;
DELIMITER //
CREATE FUNCTION `fn_appointment_payment_status`(
    p_appointment_id INT,
    p_status VARCHAR(20),
    p_confirmed_at DATETIME,
    p_current VARCHAR(10)
) RETURNS VARCHAR(10)
    READS SQL DATA
BEGIN
    DECLARE v_rows INT DEFAULT 0;
    DECLARE v_bonified INT DEFAULT 0;
    DECLARE v_paid DECIMAL(15,2) DEFAULT 0;
    DECLARE v_pending DECIMAL(15,2) DEFAULT 0;
    DECLARE v_free TINYINT DEFAULT 0;

    IF p_current = 'paid' THEN RETURN 'paid'; END IF;
    SET v_free = (p_status IN ('cancelled', 'suspended') OR (p_status = 'absent' AND p_confirmed_at IS NULL));

    SELECT COUNT(*),
           COALESCE(SUM(method = 'bonified'), 0),
           COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0)
      INTO v_rows, v_bonified, v_paid, v_pending
      FROM transactions
     WHERE appointment_id = p_appointment_id;

    IF v_rows = 0 THEN RETURN IF(v_free, 'no_charge', 'pending'); END IF;
    IF v_bonified = v_rows THEN RETURN 'paid'; END IF;
    IF v_paid > 0 AND v_pending <= 0 THEN RETURN 'paid'; END IF;
    IF v_paid > 0 AND v_pending > 0 THEN RETURN 'partial'; END IF;
    IF v_pending > 0 THEN
        IF p_status IN ('arrived', 'completed')
           OR (p_status = 'absent' AND p_confirmed_at IS NOT NULL) THEN
            RETURN 'debt';
        END IF;
        RETURN IF(v_free, 'no_charge', 'pending');
    END IF;
    RETURN IF(v_free, 'no_charge', 'pending');
END //
DELIMITER ;

DROP PROCEDURE IF EXISTS `sp_sync_appointment_payment_status`;
DELIMITER //
CREATE PROCEDURE `sp_sync_appointment_payment_status`(
    IN p_appointment_id INT
)
BEGIN
    DECLARE v_status VARCHAR(20);
    DECLARE v_confirmed_at DATETIME;
    DECLARE v_current VARCHAR(10);
    DECLARE v_new VARCHAR(10);

    SELECT status, confirmed_at, payment_status INTO v_status, v_confirmed_at, v_current
      FROM appointments WHERE id = p_appointment_id;

    IF v_status IS NOT NULL THEN
        SET v_new = fn_appointment_payment_status(p_appointment_id, v_status, v_confirmed_at, v_current);
        UPDATE appointments
           SET payment_status = v_new,
               is_paid        = (v_new = 'paid')
         WHERE id = p_appointment_id;
    END IF;
END //
DELIMITER ;

DROP TRIGGER IF EXISTS `trg_appointment_payment_status_on_change`;
DELIMITER //
CREATE TRIGGER `trg_appointment_payment_status_on_change`
BEFORE UPDATE ON `appointments`
FOR EACH ROW
BEGIN
    IF NOT (NEW.status <=> OLD.status) OR NOT (NEW.confirmed_at <=> OLD.confirmed_at) THEN
        SET NEW.payment_status = fn_appointment_payment_status(NEW.id, NEW.status, NEW.confirmed_at, NEW.payment_status);
        SET NEW.is_paid = (NEW.payment_status = 'paid');
    END IF;
END //
DELIMITER ;
SET sql_mode = @saved_sql_mode;
