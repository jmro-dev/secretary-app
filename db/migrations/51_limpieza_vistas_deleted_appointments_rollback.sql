-- Rollback de la migración 51: vuelve a crear las 3 vistas de finanzas con la definición que tenían
-- y deja deleted_appointments como estaba (sin clave primaria y sin el estado 'arrived').
-- Si después de la 51 se archivó algún turno con estado 'arrived', el cambio de estado falla:
-- revisar esas filas antes.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

ALTER TABLE `deleted_appointments`
  DROP PRIMARY KEY,
  MODIFY `status` ENUM('pending','confirmed','completed','cancelled','suspended','absent','rescheduled','reserved') DEFAULT 'pending';

CREATE OR REPLACE VIEW `view_doctor_financial_health` AS select `d`.`id` AS `doctor_id`,`d`.`full_name` AS `doctor_name`,coalesce(sum(case when `t`.`status` = 'paid' and `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end),0) AS `total_collected`,coalesce(sum(case when `t`.`status` = 'pending' then `t`.`amount` else 0 end),0) AS `total_debt`,case when sum(case when `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end) = 0 then 100 else sum(case when `t`.`status` = 'paid' and `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end) / sum(case when `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end) * 100 end AS `collection_rate_percent`,(select avg(to_days(`ta`.`changed_at`) - to_days(`t2`.`transaction_date`)) from (`transaction_audits` `ta` join `transactions` `t2` on(`ta`.`transaction_id` = `t2`.`id`)) where `t2`.`doctor_id` = `d`.`id` and `ta`.`new_status` = 'paid' and `ta`.`old_status` = 'pending') AS `avg_days_to_collect` from (`doctors` `d` left join `transactions` `t` on(`d`.`id` = `t`.`doctor_id`)) group by `d`.`id`;

CREATE OR REPLACE VIEW `view_daily_financial_summary` AS select cast(`transactions`.`transaction_date` as date) AS `report_date`,`transactions`.`doctor_id` AS `doctor_id`,sum(case when `transactions`.`is_withdrawal` = 0 and `transactions`.`status` = 'paid' then `transactions`.`amount` else 0 end) AS `total_income`,sum(case when `transactions`.`is_withdrawal` = 0 and `transactions`.`status` = 'paid' and (`transactions`.`method` = 'cash' or `transactions`.`method` = 'efectivo') then `transactions`.`amount` else 0 end) AS `total_cash`,sum(case when `transactions`.`is_withdrawal` = 1 and `transactions`.`status` = 'paid' then `transactions`.`amount` else 0 end) AS `total_withdrawal` from `transactions` group by cast(`transactions`.`transaction_date` as date),`transactions`.`doctor_id`;

CREATE OR REPLACE VIEW `view_daily_cash_reconciliation` AS select coalesce(`method`,'TOTAL') AS `payment_method`,sum(case when `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end) AS `total_income`,sum(case when `t`.`is_withdrawal` = 1 then `t`.`amount` else 0 end) AS `total_withdrawal`,sum(case when `t`.`is_withdrawal` = 0 then `t`.`amount` else 0 end) - sum(case when `t`.`is_withdrawal` = 1 then `t`.`amount` else 0 end) AS `net_balance` from `transactions` `t` where cast(`t`.`transaction_date` as date) = curdate() and `t`.`status` = 'paid' group by `t`.`method` with rollup;

SET sql_mode = @saved_sql_mode;
