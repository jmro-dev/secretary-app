# TODO — Auditoría de BBDD y recreación de specs

> Objetivo: auditar la base real, ponerla en regla y reconstruir desde ahí las reglas de
> negocio y los contratos (OpenAPI/Hurl), sin inventar nada. Cada regla debe poder rastrearse
> a una tabla, rutina, vista, trigger, servicio o confirmación explícita tuya.

## 0. Reglas del trabajo

- [ ] Crear issue/milestone específico para esta auditoría
- [ ] Rama por fase; nada de un solo PR gigante
- [ ] **Requieren confirmación humana explícita:** auth/permisos, esquema de BBDD, pagos/facturación, APIs externas
- [ ] Los dumps y backups **no se versionan** (contienen PII). Se trabaja en una BBDD descartable
- [ ] Ninguna regla se escribe como definitiva sin evidencia (schema/rutina/código) o tu confirmación

---

## 1. Fase 1 — Línea base de la BBDD

Análisis desde cero del esquema y base real:

- [x] Analizar `db/schema/01-schema.sql` estructuralmente:
  - [x] tablas/columnas/tipos (640 columnas, 46 tablas)
  - [x] índices y FKs (115 relaciones FK identificadas)
  - [x] vistas (9 vistas identificadas)
  - [x] procedimientos/funciones (14 proc, 2 func)
  - [x] triggers (4 triggers: auditoría + office_rental)
  - charset/collation: utf8mb4_general_ci por defecto
- [x] Generar inventario con `generate_inventory.py` (`db/analysis/inventario.md`)
- [x] Documentar hallazgos preliminares (`db/analysis/hallazgos.md`)
- [x] Documentar drift preliminar (`db/analysis/drift.md`)
- [ ] Ejecutar queries de integridad contra base real (en `cima-rpi`)

### Resultados iniciales (análisis del esquema 01-schema.sql)

| Objeto | Cantidad |
|---|---|
| Tablas | 46 |
| Vistas | 9 |
| Triggers | 4 |
| Procedimientos | 14 |
| Funciones | 2 |

Los triggers críticos definidos:
- `trg_office_rental_insert`
- `trg_audit_transaction_insert`
- `trg_audit_transaction_update`
- `trg_audit_transaction_delete`

**Tablas críticas sin PK:**
- `deleted_appointments`

**Tablas sin FK salientes:** 19 tablas identificadas (ver `inventario.md`)

---

## 2. Fase 2 — Reglas de negocio ✅ COMPLETA

- [x] Extraer reglas de tablas y constraints
- [x] Extraer reglas de stored procedures/funciones
- [x] Extraer reglas de vistas
- [x] Extraer reglas de triggers
- [x] Rastrear uso en código del backend (conteo de referencias)
- [x] Armar catálogo `docs/negocio/reglas.md`

### Entregables Fase 2

✅ `docs/negocio/reglas.md` - Catálogo completo de 8 secciones con 23 reglas documentadas

---

## 3. Fase 3 — Poner la BBDD en regla

- [ ] Integridad: huérfanos, duplicados, FKs faltantes
- [ ] Nombres y tipos: consistencia
- [ ] Índices: eliminar duplicados, crear faltantes
- [ ] Auditoría: revisar DEFINER, retención
- [ ] Perms: usuarios/roles/grants
- [ ] Migraciones correctivas

### Acción requerida

Para esta fase, se necesita acceso a la base real en `cima-rpi`:

```bash
ssh cima-rpi
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/01-conteos.sql
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/02-integridad.sql
# etc.
```

---

## 4. Fase 4 — Recrear specs y documentación

- [ ] `docs/negocio/`: dominio, actores, glosario, reglas
- [ ] `docs/decisiones/`: ADRs
- [ ] `openapi.yaml` desde endpoints reales
- [ ] `tests/*.hurl` por flujo crítico
- [ ] `AGENTS.md` y `README.md` recreados

---

## 5. Fase 5 — Verificación y cierre

- [ ] `pnpm lint`, `pnpm build`, tests
- [ ] `docker compose config` dev/prod
- [ ] Migraciones aplican desde cero
- [ ] Commit/PR por fase

---

## Preguntas abiertas

Ninguna por ahora.