-- Migration 40 Rollback: quita 'no_charge'. Los turnos que lo tengan pasan a 'pending' antes.
UPDATE `appointments` SET `payment_status` = 'pending' WHERE `payment_status` = 'no_charge';
UPDATE `deleted_appointments` SET `payment_status` = 'pending' WHERE `payment_status` = 'no_charge';
ALTER TABLE `appointments`
  MODIFY COLUMN `payment_status` enum('pending','paid','debt','partial') DEFAULT 'pending';
ALTER TABLE `deleted_appointments`
  MODIFY COLUMN `payment_status` enum('pending','paid','debt','partial') DEFAULT 'pending';
