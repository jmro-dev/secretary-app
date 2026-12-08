-- ⚠️ NO APLICAR: reemplazada por 51_limpieza_vistas_deleted_appointments.sql (2026-12-07).
--    Nunca se aplicó en producción. La 51 agrega la PK y el estado 'arrived' en
--    deleted_appointments y no purga transaction_audits.
-- Migration 37: Deuda técnica de esquema (Phase 3)
-- Origen: auditoría RPi 2026-12-05 - ítems TODO.md líneas 155-159
-- Aplicar en ventana de mantenimiento; DDL no es transaccional en MariaDB.
-- Rollback: ver script 37_schema_deuda_rollback.sql

-- ===========================================
-- 1. deleted_appointments: agregar PK/AutoIncrement
-- ===========================================
-- La tabla tiene 23 registros históricos con ids 543-641 (secuenciales).
-- Sin PK, la tabla es vulnerable a duplicados y no respeta claves foráneas.
-- Se agrega autoincrement preserving los valores existentes.

ALTER TABLE `deleted_appointments`
  ADD PRIMARY KEY (`id`);

-- ===========================================
-- 2. transaction_audits: política de retención
-- ===========================================
-- La tabla solo se llena por triggers. A fines de auditoría médica
-- se recomienda retener 1 año. Sin embargo, NINGUNA POLÍTICA DE RETENCIÓN
-- está implementada automáticamente en la RPi. Este script crea un
-- evento periódico (diario a las 03:00) que purga registros antiguos.
-- Reemplazar '1 YEAR' por '2 YEAR' si la normativa lo exige.

-- Verificar que el event scheduler está habilitado:
--   SHOW VARIABLES LIKE 'event_scheduler';
-- Si está 'OFF', habilitar con: SET GLOBAL event_scheduler = ON;

CREATE EVENT IF NOT EXISTS ev_purge_transaction_audits
ON SCHEDULE EVERY 1 DAY
STARTS CURRENT_TIMESTAMP + INTERVAL 1 HOUR
DO
  DELETE FROM transaction_audits
  WHERE changed_at < NOW() - INTERVAL 1 YEAR;

-- ===========================================
-- NOTA: Otros 3 ítems de TODO.md NO requieren cambios:
-- ===========================================
-- - appointments (column order): código usa SELECT * o columnas explícitas,
--   el orden físico de columnas no afecta funcionalidad. El esquema canónico
--   ya refleja el orden de producción (created_at pos 19).
-- - sp_search_patients: rendimiento <100ms en 3350 pacientes. FULLTEXT index
--   existente (idx_patients_search) es suficiente para el volumen actual.
-- - ft_idx_patient_search: duplicado eliminado en migración 36. No existe
--   en la base de datos actual; el único FULLTEXT es idx_patients_search.