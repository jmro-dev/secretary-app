-- Rollback de la migración 55: la API vuelve a no poder usar sp_delete_patient (revertir también el PR).
DROP PROCEDURE IF EXISTS `sp_delete_patient`;
DROP FUNCTION IF EXISTS `fn_patient_money_history`;
