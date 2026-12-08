-- Migration 38: un solo turno ACTIVO por doctor y horario
-- Origen: auditoría producción 2026-12-07 (78 grupos de turnos en el mismo horario).
-- Rollback: 38_appointments_unique_active_slot_rollback.sql
--
-- Problema: sp_book_appointment controla el horario con un SELECT COUNT(*) sin bloqueo
-- y no hay índice único. Dos reservas simultáneas pueden entrar las dos.
--
-- Solución: columna calculada `active_slot` = appointment_date cuando el turno está activo,
-- NULL cuando está cancelled/absent/suspended/reserved (los mismos estados que libera
-- sp_book_appointment). El índice UNIQUE (doctor_id, active_slot) admite muchos NULL,
-- así que un horario liberado se puede volver a reservar, pero nunca dos turnos activos.
--
-- Efecto en la app: cualquier INSERT/UPDATE que deje dos turnos activos en el mismo horario
-- falla con ER_DUP_ENTRY (1062). La migración 39 lo traduce a 'slot_already_taken' en
-- sp_book_appointment. Reprogramar o reactivar un turno a un horario ocupado también falla.
--
-- PRECONDICIÓN: 0 duplicados activos (ver Claude outputs/preflight_38_39.sh). Si hay, el
-- ALTER falla y no cambia nada; resolverlos antes.
-- DDL no transaccional en MariaDB: aplicar en ventana sin uso de la app.

ALTER TABLE `appointments`
  ADD COLUMN `active_slot` DATETIME
    AS (IF(`status` IN ('cancelled','absent','suspended','reserved'), NULL, `appointment_date`)) PERSISTENT
    COMMENT 'appointment_date si el turno está activo; NULL si liberó el horario',
  ADD UNIQUE KEY `uq_appointments_doctor_active_slot` (`doctor_id`, `active_slot`);
