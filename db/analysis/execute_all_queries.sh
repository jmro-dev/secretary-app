#!/bin/bash
# Script para ejecutar todas las queries de auditoría
# Uso: ./execute_all_queries.sh

DB="clinical_management"
USER="root"
PASS=""  # Se puede pasar como -pPASS

# Array de queries
QUERIES=(
    "db/analysis/queries/01-conteos.sql"
    "db/analysis/queries/02-integridad.sql"
    "db/analysis/queries/03-integridad-resto.sql"
    "db/analysis/queries/04-estructura.sql"
    "db/analysis/queries/05-detalles.sql"
    "db/analysis/queries/06-detalles-slots.sql"
)

echo "=== Ejecución de queries de auditoría ==="
echo "Base de datos: $DB"
echo ""

for q in "${QUERIES[@]}"; do
    if [ -f "$q" ]; then
        echo "--- Ejecutando: $q ---"
        mariadb -u "$USER" -p"$PASS" "$DB" < "$q"
        echo ""
    else
        echo "Archivo no encontrado: $q"
    fi
done