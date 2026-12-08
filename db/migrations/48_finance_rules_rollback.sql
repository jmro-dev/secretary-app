-- Rollback de la migración 48: quita el trigger y las reglas, y devuelve los pendientes anulados
-- por la limpieza a su estado y descripción anteriores (desde limpieza_pendientes_2026_12_07).
-- Si alguno de esos cobros se volvió a tocar después (otro estado que 'void'), no se pisa.

DROP TRIGGER IF EXISTS `trg_transactions_keep_paid`;

ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_amount`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_status`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_method`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_type`;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS `chk_transactions_withdrawal`;

SET @has_table = (SELECT COUNT(*) FROM information_schema.tables
                   WHERE table_schema = DATABASE() AND table_name = 'limpieza_pendientes_2026_12_07');
SET @sql = IF(@has_table = 1,
    'UPDATE transactions t JOIN limpieza_pendientes_2026_12_07 l ON l.transaction_id = t.id
        SET t.status = l.old_status, t.description = l.old_description
      WHERE t.status = ''void''',
    'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

DROP TABLE IF EXISTS `limpieza_pendientes_2026_12_07`;
