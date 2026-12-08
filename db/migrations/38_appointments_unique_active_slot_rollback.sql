-- Migration 38 Rollback: quitar el índice único de turno activo y su columna calculada.
ALTER TABLE `appointments`
  DROP INDEX `uq_appointments_doctor_active_slot`,
  DROP COLUMN `active_slot`;
