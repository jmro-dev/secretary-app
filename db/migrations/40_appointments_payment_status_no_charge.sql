-- Migration 40: nuevo estado de pago 'no_charge' (sin cargo: no pagó y no debe)
-- Origen: decisión del consultorio 2026-12-07. Un turno cancelado, suspendido o ausente sin confirmar
-- que no se pagó no debe figurar como 'pending' (pendiente de cobro) ni como deuda.
-- Rollback: 40_appointments_payment_status_no_charge_rollback.sql
-- Agregar un valor al final del enum no reescribe la tabla.
-- deleted_appointments guarda copia del turno al borrarlo: necesita el mismo valor.

ALTER TABLE `appointments`
  MODIFY COLUMN `payment_status` enum('pending','paid','debt','partial','no_charge') DEFAULT 'pending';

ALTER TABLE `deleted_appointments`
  MODIFY COLUMN `payment_status` enum('pending','paid','debt','partial','no_charge') DEFAULT 'pending';
