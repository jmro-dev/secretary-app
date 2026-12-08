-- Migration 42 Rollback: quita el evento, el procedimiento y la cola de pendientes.
-- ATENCIÓN: borra la tabla pending_reviews con su historial de resoluciones. Respaldarla antes si se usó.
DROP EVENT IF EXISTS `ev_refresh_pending_reviews`;
DROP PROCEDURE IF EXISTS `sp_refresh_pending_reviews`;
DROP TABLE IF EXISTS `pending_reviews`;
DELETE FROM `system_settings` WHERE `setting_key` = 'review_window_days';
