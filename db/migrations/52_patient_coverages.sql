-- Migration 52: coberturas por paciente (parte 1 de 4 del precio en la base).
-- Origen: revisión de precios 2026-12-08. Una institución (municipio) o una obra social llama por
--         un paciente puntual y cubre todo, un monto fijo o un porcentaje, a veces solo con un
--         médico, por uno o varios turnos, y a veces paga por adelantado. Varía por paciente aunque
--         venga del mismo pagador.
-- Requiere: nada. Rollback: 52_patient_coverages_rollback.sql
--
-- 1. Tabla patient_coverages: una fila por cobertura de un paciente con un pagador.
--      - pagador: institution_id u insurance_id (exactamente uno);
--      - doctor_id opcional: la cobertura vale solo con ese médico;
--      - coverage_mode: 'total' (paga todo), 'fixed' (paga coverage_value por turno),
--        'percent' (paga coverage_value % del precio);
--      - agreed_price opcional: precio convenido que reemplaza al del médico;
--      - services: qué servicios cubre (por defecto consultas presenciales y virtuales);
--      - max_appointments opcional (vacío = sin límite), valid_from / valid_until;
--      - priority: si hay más de un pagador, el 1 cubre primero y el siguiente lo que falte.
-- 2. transactions.coverage_id: la deuda del pagador y su pago adelantado quedan atados a la
--    cobertura (y por lo tanto al paciente). Lo usa la parte 2.
-- 3. Carga de lo de hoy: cada paciente con institución recibe una cobertura que reproduce el
--    cálculo actual de la app (priceCalculator.js) con el precio de su institución:
--      - con precio fijo del paciente (tariff_override): la institución paga precio - fijo;
--      - con recargo (tariff_percent > 0): la institución paga 100 - recargo %;
--      - si no: paga todo.
--    Si la institución no tiene precio, hoy la app le cobra todo al paciente: no se crea cobertura.
--    No toca patients, institutions ni deudas existentes. La app no usa la tabla hasta la parte 3.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

CREATE TABLE `patient_coverages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `institution_id` int(11) DEFAULT NULL,
  `insurance_id` int(11) DEFAULT NULL,
  `doctor_id` int(11) DEFAULT NULL,
  `affiliate_number` varchar(100) DEFAULT NULL,
  `coverage_mode` enum('total','fixed','percent') NOT NULL DEFAULT 'total',
  `coverage_value` decimal(10,2) DEFAULT NULL,
  `agreed_price` decimal(10,2) DEFAULT NULL,
  `services` set('consultation','virtual_consultation','prescription','medical_license','certificate') NOT NULL DEFAULT 'consultation,virtual_consultation',
  `max_appointments` int(11) DEFAULT NULL,
  `valid_from` date NOT NULL DEFAULT curdate(),
  `valid_until` date DEFAULT NULL,
  `priority` tinyint(4) NOT NULL DEFAULT 1,
  `status` enum('active','cancelled') NOT NULL DEFAULT 'active',
  `notes` varchar(255) DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_coverage_patient` (`patient_id`,`status`,`valid_from`),
  KEY `fk_coverage_institution` (`institution_id`),
  KEY `fk_coverage_insurance` (`insurance_id`),
  KEY `fk_coverage_doctor` (`doctor_id`),
  KEY `fk_coverage_created_by` (`created_by`),
  CONSTRAINT `fk_coverage_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`),
  CONSTRAINT `fk_coverage_institution` FOREIGN KEY (`institution_id`) REFERENCES `institutions` (`id`),
  CONSTRAINT `fk_coverage_insurance` FOREIGN KEY (`insurance_id`) REFERENCES `insurances` (`id`),
  CONSTRAINT `fk_coverage_doctor` FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`),
  CONSTRAINT `fk_coverage_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_coverage_one_payer` CHECK ((`institution_id` IS NULL) <> (`insurance_id` IS NULL)),
  CONSTRAINT `chk_coverage_value` CHECK (
       (`coverage_mode` = 'total'   AND `coverage_value` IS NULL)
    OR (`coverage_mode` = 'fixed'   AND `coverage_value` IS NOT NULL AND `coverage_value` >= 0)
    OR (`coverage_mode` = 'percent' AND `coverage_value` IS NOT NULL AND `coverage_value` BETWEEN 0 AND 100)),
  CONSTRAINT `chk_coverage_agreed_price` CHECK (`agreed_price` IS NULL OR `agreed_price` > 0),
  CONSTRAINT `chk_coverage_services` CHECK (`services` <> ''),
  CONSTRAINT `chk_coverage_max_appointments` CHECK (`max_appointments` IS NULL OR `max_appointments` > 0),
  CONSTRAINT `chk_coverage_dates` CHECK (`valid_until` IS NULL OR `valid_until` >= `valid_from`),
  CONSTRAINT `chk_coverage_priority` CHECK (`priority` >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  COMMENT='Cobertura de un pagador (institución u obra social) para un paciente puntual';

ALTER TABLE `transactions`
  ADD COLUMN `coverage_id` int(11) DEFAULT NULL AFTER `institution_id`,
  ADD KEY `fk_transaction_coverage` (`coverage_id`),
  ADD CONSTRAINT `fk_transaction_coverage` FOREIGN KEY (`coverage_id`) REFERENCES `patient_coverages` (`id`);

INSERT INTO `patient_coverages`
  (`patient_id`, `institution_id`, `affiliate_number`, `coverage_mode`, `coverage_value`, `agreed_price`, `valid_from`, `notes`)
SELECT p.id, p.institution_id, p.affiliate_number,
       CASE WHEN COALESCE(p.tariff_override, 0) > 0 THEN 'fixed'
            WHEN COALESCE(p.tariff_percent, 0) > 0  THEN 'percent'
            ELSE 'total' END,
       CASE WHEN COALESCE(p.tariff_override, 0) > 0 THEN GREATEST(i.base_price - p.tariff_override, 0)
            WHEN COALESCE(p.tariff_percent, 0) > 0  THEN GREATEST(100 - p.tariff_percent, 0)
            ELSE NULL END,
       i.base_price,
       '2000-01-01',
       'Migración 52: cobertura que reproduce el cálculo anterior'
  FROM patients p
  JOIN institutions i ON i.id = p.institution_id
 WHERE i.base_price > 0;  -- sin precio de institución la app hoy le cobra todo al paciente: sin cobertura

SET sql_mode = @saved_sql_mode;
