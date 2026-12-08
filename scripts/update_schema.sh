#!/bin/bash
# server/01-schema.sql es el esquema base de producción (antes de la migración 38).
# Ya no se regenera desde la base de desarrollo: esa base tiene aplicadas las migraciones
# y volcarla haría que se apliquen dos veces al crear una base nueva.
# Los cambios de esquema van como migración nueva: ver db/migrations/README.md.
echo "server/01-schema.sql no se regenera. Agregá una migración en db/migrations/ (ver README.md)." >&2
exit 1
