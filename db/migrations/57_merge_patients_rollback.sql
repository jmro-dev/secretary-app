-- Rollback de la migración 57. Las fichas ya unidas no se separan: para eso, el respaldo previo.
DROP PROCEDURE IF EXISTS `sp_merge_patients`;
