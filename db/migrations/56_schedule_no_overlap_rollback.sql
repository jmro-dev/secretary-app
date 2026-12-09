-- Rollback de la migración 56: los bloques de horario vuelven a poder pisarse.
DROP TRIGGER IF EXISTS `trg_doctor_schedules_no_overlap_upd`;
DROP TRIGGER IF EXISTS `trg_doctor_schedules_no_overlap_ins`;
DROP PROCEDURE IF EXISTS `sp_check_schedule_overlap`;
