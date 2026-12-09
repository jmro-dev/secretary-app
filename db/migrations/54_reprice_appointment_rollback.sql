-- Rollback de la migración 54: borra sp_reprice_appointment (la API vuelve a no recalcular al cambiar el tipo).
DROP PROCEDURE IF EXISTS `sp_reprice_appointment`;
