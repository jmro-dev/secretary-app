# Base de datos (`db/`)

Fuente de verdad del esquema físico de **secretary-app** (MariaDB / MySQL).

## Contenido

| Carpeta | Qué guarda |
|---|---|
| `schema/01-schema.sql` | Esquema consolidado vigente (tablas, vistas, rutinas y triggers), **sin datos**. |
| `migrations/` | Migraciones incrementales. Knex ya es dependencia de `services/api`, pero todavía no se usa como runner. |
| `seeds/01-catalogos.sql` | Catálogos sin PII: `system_settings` (sin config de entorno), `insurances`, `active_holidays`, `vademecum`, `consultorios` e `institutions`. |
| `seeds/*.sql` (resto) | Datos de demo/prueba, ignorados por git. |
| `analysis/` | Inventario, ERD, mapeo negocio ↔ tablas, drift contra la RPi y hallazgos. |

## Regla de propiedad

Ningún servicio es dueño del esquema: se versiona **acá**. `services/api` solo lo consume.
El contenedor `db` de `infra/compose/docker-compose.yml` monta `db/schema/01-schema.sql` como script de inicialización.

## Cómo se carga

```bash
pnpm run setup          # crea la base y carga db/schema/01-schema.sql
```

O manualmente contra el contenedor de desarrollo:

```bash
docker exec -i secretary-db-dev mariadb -u root -p"$DB_PASSWORD" "$DB_NAME" < db/schema/01-schema.sql
```

Los catálogos se cargan después (sin datos de pacientes):

```bash
docker exec -i secretary-db-dev mariadb -u root -p"$DB_PASSWORD" "$DB_NAME" < db/seeds/01-catalogos.sql
```

## Regenerar el esquema y los catálogos

El esquema versionado **no se edita a mano**. Se genera sin datos desde la base fusionada de
auditoría y se normaliza (sin `DEFINER`, sin `AUTO_INCREMENT`), para no filtrar usuarios del
servidor ni valores que dependen de los datos:

```bash
# 1) dump sin datos desde la base de referencia
docker exec cimadb-audit mariadb-dump -uroot --no-data --routines --triggers --events \
  --single-transaction --default-character-set=utf8mb4 clinical_merged > /tmp/merged-schema.sql

# 2) normalizar a db/schema/01-schema.sql (ver script en el PR de consolidación)

# 3) catálogos sin PII y sin config de entorno
docker exec cimadb-audit mariadb-dump -uroot --no-create-info --complete-insert \
  --single-transaction clinical_prod \
  active_holidays consultorios institutions insurances vademecum
docker exec cimadb-audit mariadb-dump -uroot --no-create-info --complete-insert \
  --single-transaction \
  --where="setting_key NOT IN ('public_base_url','staff_base_url','finance_spreadsheet_id')" \
  clinical_prod system_settings

# 4) refrescar el inventario
python3 db/analysis/generate_inventory.py db/schema/01-schema.sql services/api db/analysis/inventario.md
```

Ver `db/analysis/drift-rpi.md` para la diferencia entre el repo y producción y cómo medirla.
