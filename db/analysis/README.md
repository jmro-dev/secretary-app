# Análisis de la base de datos

Objetivo: verificar si el esquema **cumple con el negocio** antes de tocar backend o frontend.

## Protocolo

1. **Inventario de objetos**: tablas, vistas, procedimientos, funciones y triggers, con cantidad de columnas e índices.
2. **ERD por dominio**: turnos, pacientes, profesionales, finanzas, comunicación, configuración y auditoría (Mermaid).
3. **Mapeo negocio → tablas**: cada capacidad del producto (README, `docs/`, `openspec/specs/`) contra las tablas que la soportan.
4. **Mapeo backend → tablas**: qué tablas consume realmente `services/api` (repositorios y SQL embebido).
5. **Brechas**: tablas huérfanas, columnas sin uso, reglas de negocio no modeladas, datos duplicados y deuda de integridad.

## Entregables

| Archivo | Contenido |
|---|---|
| `inventario.md` | Conteo y listado de objetos del esquema. |
| `dominios/*.md` | ERD y explicación por dominio de negocio. |
| `gaps.md` | Diferencias entre negocio, esquema y backend. |
| `decisiones.md` | Decisiones y supuestos que requieren confirmación humana. |

## Regla

El análisis es **de solo lectura**. No se modifica el esquema ni se ejecutan migraciones en esta etapa.
