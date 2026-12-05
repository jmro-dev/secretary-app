# Base de datos (`db/`)

Fuente de verdad del esquema físico de **secretary-app** (MariaDB / MySQL).

## Contenido

| Carpeta | Qué guarda |
|---|---|
| `schema/01-schema.sql` | Esquema consolidado vigente (tablas, vistas, rutinas, triggers y catálogos). |
| `migrations/` | Migraciones incrementales. Knex ya es dependencia de `services/api`, pero todavía no se usa como runner. |
| `seeds/` | Datos de demo/prueba. Los `.sql` están ignorados por git; solo se versionan plantillas. |
| `analysis/` | Inventario, ERD, mapeo negocio ↔ tablas y hallazgos. |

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
