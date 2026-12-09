# Migraciones de la base

La base de CIMA (`clinical_management`, MariaDB 10.6) es la fuente de la lógica de plata: vistas,
funciones, procedures y reglas. La API solo las llama y el front solo muestra.

## Cómo se arma una base

0. `db/initdb/00-database.sql`: la base en `utf8mb4_unicode_ci`, como producción (la API se conecta así;
   con `general_ci` Finanzas falla por mezcla de colaciones).
1. `server/01-schema.sql`: esquema de producción volcado sin datos (incluye la migración 36:
   triggers de auditoría, índices y `fk_transaction_rental`). No se edita a mano.
2. `db/migrations/NN_*.sql`, de la 38 en adelante, en orden numérico.

Con Docker, al crear una base nueva (volumen vacío) los tres pasos corren solos;
`db/initdb/02-migrations.sh` aplica cada migración (sin los `_rollback`) después del esquema.
Una base que ya existe no se toca.

## Producción

Las migraciones se aplican a mano, una por vez, con su script de respaldo y confirmación.
Producción tiene aplicadas de la 38 a la 60 (la 61 se aplica con el PR de entregas que se ajustan solas, cobros registrados tarde y precio del día).

- La 37 nunca se aplicó: la reemplazó la 51 y no está acá.
- La 51 agrega la PK de `deleted_appointments` (el esquema base no la trae). Usa `IF NOT EXISTS`
  para que se pueda volver a correr sin error.

## Agregar una migración

- Número siguiente, `NN_descripcion.sql` y su `NN_descripcion_rollback.sql`.
- Que se pueda aplicar sobre una base nueva (esquema + migraciones anteriores) y sobre producción.
- Sin hosts, IPs ni datos de pacientes: el repositorio es público.
