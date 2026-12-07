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
- [~] Ejecutar queries de integridad contra base real
  - ⚠️ Las queries 01–02 se corrieron el 2026-12-06 contra **`cimadb-audit`, una copia local**, no contra producción. La copia se cargó sin triggers.
  - Hallazgos de datos medidos en la copia (conteos iguales a producción: 3350 pacientes / 2089 citas / 2134 transacciones). **Pendiente reconfirmar en producción:**
    - 67 citas huérfanas (la query cuenta citas sin paciente **o** sin doctor; separar los casos)
    - 3192 pacientes sin DNI (esperable: importación sin DNI, se completa a mano)
    - 3 grupos de DNIs duplicados
    - Tabla `deleted_appointments` sin PK
  - ✅ Verificado en producción el 2026-12-07: los 4 triggers, `fk_transaction_rental` y los índices de la migración 36 **están instalados** (aplicados el 2026-12-05).
  - [x] Re-correr 01–06 contra producción con `run_audit_queries.sh` (2026-12-07). **Confirmados** los hallazgos de datos; aparecieron nuevos (doble reserva de turnos, `google_sync_queue` trabada, tokens huérfanos). Ver `db/analysis/hallazgos.md` → *Resultados en producción*.
  - Producción = contenedor `secretary-legacy-db`, base `clinical_management` (`ssh cima-rpi-public`). No existe ningún contenedor `cimadb`.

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

### Hallazgos de auditoría (confirmados en producción 2026-12-07)

- [ ] Integridad: huérfanos, duplicados, FKs faltantes
  - [x] **67 citas sin paciente** (`patient_id` NULL) - borradas el 2026-12-07, archivadas en `deleted_appointments`, respaldo local fuera del repo. Origen del NULL sin determinar.
  - [x] **Turnos en el mismo horario** - 379 turnos de la migración del 2026-11-18 borrados el 2026-12-07. El último grupo (13/04/2026 09:00) se resolvió cancelando el turno 1346; se conserva el 1334. 0 duplicados activos.
  - [x] Migraciones 38 (turno único activo por doctor y horario) y 39 (`sp_book_appointment` exige paciente y traduce duplicado a `slot_already_taken`) aplicadas en producción el 2026-12-07, respaldo previo local.
  - [ ] API: mapear el error `patient_required` de `sp_book_appointment` a 400 (hoy llega como 500)
  - 3192 pacientes sin DNI (95%) - esperable: importación sin DNI, se completa a mano al contactar al paciente. No requiere acción.
  - **3 grupos DNIs duplicados** - conflicto de identidad
- [ ] Nombres y tipos: consistencia
- [ ] Índices: eliminar duplicados, crear faltantes
- [ ] Auditoría: revisar DEFINER, retención
  - ✅ Los 4 triggers de auditoría están instalados en producción (migración 36, verificado 2026-12-07)
- [ ] Perms: usuarios/roles/grants
- [ ] Migraciones correctivas

### Hallazgos específicos

1. **Tabla `deleted_appointments`** - Sin PK definida en esquema
   - Necesaria migración para agregar PK

### Acción requerida

Re-correr la auditoría contra producción (solo lectura, pide la contraseña root):
```bash
bash "Claude outputs/run_audit_queries.sh"
```

Después, crear migraciones a partir de 38 (la 36 ya está aplicada) según `Claude outputs/plan_migraciones_bbdd.md`.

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