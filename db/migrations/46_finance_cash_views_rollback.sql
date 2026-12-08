-- Migration 46 Rollback: borra las funciones, vistas y procedimientos de Finanzas de la 46.
-- No toca datos. Los cierres/entregas que hayan registrado los procedimientos quedan (son transacciones
-- normales). Las transacciones anuladas con sp_void_transaction quedan con status 'void'
-- (la app anterior no las suma como pagadas ni pendientes; para revertir una: status y descripción a mano).
-- Antes de este rollback hay que volver a desplegar la versión de la app que no usa estos objetos.

DROP PROCEDURE IF EXISTS `sp_void_transaction`;
DROP PROCEDURE IF EXISTS `sp_deliver_cash`;
DROP PROCEDURE IF EXISTS `sp_close_pending_days`;
DROP PROCEDURE IF EXISTS `sp_close_cash_day`;
DROP PROCEDURE IF EXISTS `sp_close_cash_day_quiet`;

DROP VIEW IF EXISTS `v_debt_summary`;
DROP VIEW IF EXISTS `v_debts`;
DROP VIEW IF EXISTS `v_finance_summary`;
DROP VIEW IF EXISTS `v_cash_pending_closures`;
DROP VIEW IF EXISTS `v_cash_box`;
DROP VIEW IF EXISTS `v_cash_daily`;
DROP VIEW IF EXISTS `v_cash_movements`;

DROP FUNCTION IF EXISTS `fn_debt_state`;
DROP FUNCTION IF EXISTS `fn_cash_delta`;
DROP FUNCTION IF EXISTS `fn_payment_channel`;
DROP FUNCTION IF EXISTS `fn_local_today`;
DROP FUNCTION IF EXISTS `fn_local_now`;
