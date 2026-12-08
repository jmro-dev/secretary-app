#!/bin/bash
# Se ejecuta solo al crear una base nueva (volumen vacío), después de 01-schema.sql.
# Aplica en orden numérico todas las migraciones de db/migrations (montada en /migrations),
# salvo los _rollback. Así una base recién creada queda igual que producción.
# Durante la inicialización MariaDB escucha solo por socket local.
set -euo pipefail

ROOT_PASSWORD="${MARIADB_ROOT_PASSWORD:-${MYSQL_ROOT_PASSWORD:-}}"
DATABASE="${MARIADB_DATABASE:-${MYSQL_DATABASE:-clinical_management}}"

for f in $(ls /migrations/*.sql | grep -v '_rollback\.sql$' | sort -V); do
    echo "[migraciones] aplicando $(basename "$f")"
    MYSQL_PWD="$ROOT_PASSWORD" mariadb --protocol=socket -uroot "$DATABASE" < "$f"
done
