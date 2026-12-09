-- Rollback de la migración 52: saca transactions.coverage_id y borra patient_coverages.
-- Se pierden las coberturas cargadas después de la 52 y el vínculo de sus cobros con la cobertura
-- (los cobros quedan, con su institution_id). Revisar antes si hay coberturas cargadas a mano:
--   SELECT * FROM patient_coverages WHERE notes IS NULL OR notes NOT LIKE 'Migración 52:%';

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

ALTER TABLE `transactions`
  DROP FOREIGN KEY `fk_transaction_coverage`,
  DROP KEY `fk_transaction_coverage`,
  DROP COLUMN `coverage_id`;

DROP TABLE IF EXISTS `patient_coverages`;

SET sql_mode = @saved_sql_mode;
