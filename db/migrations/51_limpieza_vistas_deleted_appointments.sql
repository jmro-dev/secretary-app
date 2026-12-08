-- Migration 51: limpieza chica de la base (reemplaza a la 37, que nunca se aplicó).
-- Origen: revisión de objetos sin uso (2026-12-07, bitácora sección 8). La app nueva quedó
--         desconectada de la base de producción; la usa solo el legacy.
-- Requiere: nada. Rollback: 51_limpieza_vistas_deleted_appointments_rollback.sql
--
-- 1. Se borran 3 vistas de finanzas que no usa ninguna app ni ningún objeto de la base, y que
--    además calculaban mal (CURDATE() en UTC, sumaban todo el histórico):
--      view_doctor_financial_health, view_daily_financial_summary, view_daily_cash_reconciliation
--    Las finanzas salen de las vistas de la migración 46 (v_cash_*, v_finance_summary, v_debts).
-- 2. deleted_appointments (archivo de turnos borrados por las limpiezas):
--      - clave primaria en id (los ids son únicos);
--      - el estado admite 'arrived' (llegó), igual que appointments; antes archivar un turno
--        con ese estado fallaba.
-- De la 37 NO se toma la purga automática de transaction_audits: borraba historia de cobros y la
-- tabla es chica.
-- No modifica datos.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP VIEW IF EXISTS `view_doctor_financial_health`;
DROP VIEW IF EXISTS `view_daily_financial_summary`;
DROP VIEW IF EXISTS `view_daily_cash_reconciliation`;

ALTER TABLE `deleted_appointments`
  MODIFY `status` ENUM('pending','confirmed','completed','cancelled','suspended','absent','rescheduled','arrived','reserved') DEFAULT 'pending',
  ADD PRIMARY KEY IF NOT EXISTS (`id`);  -- el esquema base no la trae: en una base nueva la agrega esta migración

SET sql_mode = @saved_sql_mode;
