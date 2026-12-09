-- Rollback de la migración 58: se vuelve a poder cargar dos pacientes con el mismo DNI.
DROP TRIGGER IF EXISTS `trg_patients_unique_dni_upd`;
DROP TRIGGER IF EXISTS `trg_patients_unique_dni_ins`;
DROP PROCEDURE IF EXISTS `sp_check_patient_dni`;
DROP FUNCTION IF EXISTS `fn_normalize_dni`;
