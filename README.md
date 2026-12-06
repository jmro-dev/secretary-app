# Secretary App

Sistema de gestión clínica y administrativa.

## Auditoría de BBDD

Ver [db/analysis/README.md](./db/analysis/README.md) para la auditoría completa de la base de datos.

| Informe | Descripción |
|---|---|
| [`db/analysis/inventario.md`](db/analysis/inventario.md) | Inventario de 46 tablas, 115 FKs, referencias de backend |
| [`db/analysis/drift.md`](db/analysis/drift.md) | Comparación de esquema vs base real |
| [`db/analysis/hallazgos.md`](db/analysis/hallazgos.md) | Hallazgos de auditoría y queries para verificar |
| [`docs/negocio/reglas.md`](docs/negocio/reglas.md) | Catálogo de 23 reglas de negocio |

## Estructura

```
db/
├── schema/01-schema.sql     # Esquema MariaDB 10.6
├── migrations/              # Migraciones versionadas
└── analysis/                # Auditoría actualizada
    ├── README.md
    ├── inventario.md
    ├── drift.md
    ├── hallazgos.md
    └── queries/             # Scripts de análisis
```

## Uso

```bash
# Generar inventario
python3 db/analysis/generate_inventory.py \
    db/schema/01-schema.sql \
    services/api \
    db/analysis/inventario.md
```

## Contacto

Servidor: alias SSH `cima-rpi` (Tailscale) o `cima-rpi-public` (acceso público), definidos en `~/.ssh/config`. Host, usuario y puertos no se versionan.