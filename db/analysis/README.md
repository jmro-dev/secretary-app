# Análisis de Base de Datos

Este directorio contiene los artefactos de auditoría de la base de datos secretaria-app.

## Estructura

```
db/analysis/
├── README.md              # Este archivo
├── generate_inventory.py   # Script para generar inventario de esquema
├── inventario.md           # Inventario automático de tablas/columnas/FKs
├── drift.md               # Comparación de esquema vs base real
├── hallazgos.md           # Hallazgos de auditoría y su estado
└── queries/               # Scripts SQL de análisis
    ├── 01-conteos.sql          # Conteos de filas por tabla
    ├── 02-integridad.sql       # Análisis de integridad referencial
    ├── 03-integridad-resto.sql # Más análisis de integridad
    ├── 04-estructura.sql       # Análisis de estructura (colaciones, PKs)
    ├── 05-detalles.sql         # Detalles de hallazgos específicos
    └── 06-detalles-slots.sql   # Análisis de slots de turnos
```

## Uso

### Generar inventario

```bash
python3 db/analysis/generate_inventory.py \
    db/schema/01-schema.sql \
    services/api \
    db/analysis/inventario.md
```

### Ejecutar queries de análisis

#### Local (contenedor audit)

```bash
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/01-conteos.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/02-integridad.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/03-integridad-resto.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/04-estructura.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/05-detalles.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/06-detalles-slots.sql
```

#### Producción (RPi, contenedor `secretary-legacy-db`)

```bash
# Desde el repo, en tu máquina. Pide la contraseña root de MariaDB.
bash "Claude outputs/run_audit_queries.sh"

# O una query suelta (interactiva):
ssh -t cima-rpi-public 'docker exec -it secretary-legacy-db mariadb -u root -p clinical_management'
```

### Ver drift

El archivo [`drift.md`](./drift.md) muestra la comparación entre el esquema versionado y la base real.

### Ver hallazgos

El archivo [`hallazgos.md`](./hallazgos.md) enumera los hallazgos de auditoría con su estado de resolución.

## Inventario resumido

| Objeto | Cantidad |
|---|---|
| Tablas | 46 |
| Vistas | 9 |
| Triggers | 4 |
| Procedimientos | 14 |
| Funciones | 2 |

### Tablas críticas

- `deleted_appointments`: Sin PK definido
- `transaction_audits`: 0 filas, usada por triggers de auditoría
- `user_typing_status`: PK compuesto (`user_id, target_id`)

### Referencias del backend

| Tabla |_refs_ |
|---|---|
| appointments | 187 |
| doctors | 146 |
| patients | 139 |
| transactions | 97 |
| users | 94 |

## Próximos pasos

1. Ejecutar queries en `hallazgos.md` para obtener datos reales
2. Comparar con `drift.md` para validar migraciones aplicadas
3. Documentar reglas de negocio derivadas de triggers/procedimientos