-- Migration 37 Rollback: Deuda técnica de esquema (Phase 3)
-- Ejecutar SOLO si la migración 37 causa problemas.
-- NOTA: Recuperar PK de deleted_appointments requiere volver a la tabla sin PK,
-- lo cual es antinatural; por eso el rollback solo elimina el evento del scheduler.

-- ===========================================
-- Eliminar el evento de purga
-- ===========================================
DROP EVENT IF EXISTS ev_purge_transaction_audits;

-- ===========================================
-- NOTA: Recuperar el PK de deleted_appointments requiere un restore backup
-- o recrear la tabla original. No se sugiere hacerlo automáticamente.