-- Migration 48: reglas fijas para transactions y limpieza de pendientes que no corresponden.
-- Origen: diagnóstico de /finances (2026-12-07, db/analysis/finanzas-diagnostico.md). La base no
--         impedía montos negativos, estados o medios de pago escritos de cualquier forma, retiros
--         con is_withdrawal incoherente ni borrar cobros ya registrados. Además quedaban como
--         "pendientes" cobros de turnos cancelados ($13,6 M) y de turnos ya cerrados como pagados
--         ($7,4 M), que inflaban la deuda.
-- Requiere: migraciones 46 (fn_debt_state, sp_void_transaction) y 47.
-- Rollback: 48_finance_rules_rollback.sql
--
-- 1. Limpieza: cada cobro pendiente cuyo estado de deuda es 'not_applicable' (fn_debt_state: turno
--    cancelado, suspendido, ausente sin confirmar, ya pagado o bonificado; solicitud ya pagada o
--    bonificada) pasa a 'void' con el motivo al final de la descripción, igual que una anulación
--    a mano. No se borra nada. Quedan guardados en `limpieza_pendientes_2026_12_07` (id, estado y
--    descripción anteriores) para el rollback. Los pendientes "sin vínculo" y los de turnos por
--    venir NO se tocan.
-- 2. Reglas (CHECK) en transactions:
--      monto >= 0; estado paid / pending / void; medio de pago conocido (o NULL = efectivo);
--      tipo income, income_*, expense, expense_* o withdrawal; type = 'withdrawal' sí y solo si
--      is_withdrawal = 1.
-- 3. Trigger: un movimiento 'paid' no se puede borrar (se anula con sp_void_transaction). Los
--    pendientes se siguen borrando como hasta ahora (la app los reemplaza al cobrar).
-- Los procedimientos no abren transacción; este archivo corre en el cliente mariadb (autocommit).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ---------------------------------------------------------------- 1. limpieza
CREATE TABLE IF NOT EXISTS `limpieza_pendientes_2026_12_07` (
    `transaction_id`     INT NOT NULL PRIMARY KEY,
    `amount`             DECIMAL(10,2) NULL,
    `appointment_id`     INT NULL,
    `request_id`         INT NULL,
    `institution_id`     INT NULL,
    `motivo`             VARCHAR(80) NOT NULL,
    `old_status`         VARCHAR(50) NULL,
    `old_description`    VARCHAR(255) NULL,
    `cleaned_at`         DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO `limpieza_pendientes_2026_12_07`
    (transaction_id, amount, appointment_id, request_id, institution_id, motivo, old_status, old_description, cleaned_at)
SELECT t.id, t.amount, t.appointment_id, t.request_id, t.institution_id,
       CASE
           WHEN t.appointment_id IS NOT NULL AND COALESCE(a.bonified, 0) = 1 THEN 'turno bonificado'
           WHEN a.status = 'cancelled' THEN 'turno cancelado'
           WHEN a.status = 'suspended' THEN 'turno suspendido'
           WHEN a.status = 'absent' THEN 'ausente sin confirmar'
           WHEN t.appointment_id IS NOT NULL THEN 'el turno ya figura pagado'
           WHEN t.request_id IS NOT NULL THEN 'la solicitud ya figura pagada o bonificada'
           ELSE 'no corresponde'
       END,
       t.status, t.description, fn_local_now()
  FROM transactions t
  LEFT JOIN appointments a ON a.id = t.appointment_id
 WHERE t.status = 'pending'
   AND COALESCE(t.is_withdrawal, 0) = 0
   AND fn_debt_state(t.appointment_id, t.request_id, t.rental_id) = 'not_applicable';

UPDATE transactions t
  JOIN `limpieza_pendientes_2026_12_07` l ON l.transaction_id = t.id
   SET t.status = 'void',
       t.description = LEFT(CONCAT(COALESCE(l.old_description, ''), ' [ANULADA ',
                                   DATE_FORMAT(l.cleaned_at, '%d/%m/%Y'), ' por limpieza: ', l.motivo, ']'), 255)
 WHERE t.status = 'pending';

-- ---------------------------------------------------------------- 2. reglas
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_amount`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_status`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_method`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_type`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_withdrawal`;

ALTER TABLE transactions
    ADD CONSTRAINT `chk_transactions_amount` CHECK (`amount` >= 0),
    ADD CONSTRAINT `chk_transactions_status` CHECK (`status` IN ('paid', 'pending', 'void')),
    ADD CONSTRAINT `chk_transactions_method` CHECK (`method` IS NULL OR `method` IN
        ('cash', 'transfer', 'debit', 'credit', 'mercadopago', 'bonified', 'on_account')),
    ADD CONSTRAINT `chk_transactions_type` CHECK (`type` IN ('income', 'expense', 'withdrawal')
        OR `type` LIKE 'income\_%' OR `type` LIKE 'expense\_%'),
    ADD CONSTRAINT `chk_transactions_withdrawal` CHECK ((`type` = 'withdrawal') = (COALESCE(`is_withdrawal`, 0) = 1));

-- ---------------------------------------------------------------- 3. no borrar lo registrado
DROP TRIGGER IF EXISTS `trg_transactions_keep_paid`;
DELIMITER //
CREATE TRIGGER `trg_transactions_keep_paid` BEFORE DELETE ON `transactions`
FOR EACH ROW
BEGIN
    IF OLD.status = 'paid' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Un cobro, gasto o entrega registrado no se borra: anulalo (queda en la historia con el motivo).';
    END IF;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
