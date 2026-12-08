-- Se ejecuta solo al crear una base nueva, antes de 01-schema.sql.
-- Producción tiene la base en utf8mb4_unicode_ci (el servidor queda en utf8mb4_general_ci).
-- Las funciones y tablas creadas sin colación explícita toman la de la base, y la API se
-- conecta en utf8mb4_unicode_ci: si la base queda en general_ci, Finanzas falla con
-- "Illegal mix of collations". Las tablas del esquema traen su colación explícita.
ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
