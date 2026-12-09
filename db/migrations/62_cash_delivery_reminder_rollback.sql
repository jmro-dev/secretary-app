-- Rollback de la migración 62: se quita el aviso de entrega de caja. Revertir ANTES el PR que lo usa
-- (GET /finances/cash/reminder). La hora del corte queda guardada en system_settings (no molesta).
DROP VIEW IF EXISTS `v_cash_reminder`;
DROP FUNCTION IF EXISTS `fn_cash_cutoff_at`;
