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
    - Tabla `deleted_appointments` sin PK (migración 51)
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
  - [x] API legacy: turno sin paciente → 400 y horario ocupado → 409 en vez de 500 (PR #770). Front: "Sin cargo" y mensajes del servidor al guardar turnos (PR #771). Desplegado 2026-12-07
  - [x] **Revisar horarios del médico** (2026-12-07): revisado en producción y reglas acordadas (ver bitácora, sección 3b). La duración es orientativa y las superposiciones se permiten; la migración 38 no choca (3 casos en 90 días)
  - [x] Migración 49 (sobreturno calculado en la base + reglas de horarios) aplicada en producción el 2026-12-07 (respaldo `pre_49_2026-12-07_162344.sql.gz`): 362 marcas corregidas
  - [x] PR #783 mergeado y desplegado (2026-12-07)
  - [x] Migración 50 aplicada en producción (2026-12-07, respaldo `pre_50_2026-12-07_213131.sql.gz`)
  - [x] Dos o tres turnos en una hora: PR #785 mergeado (botón "Otro turno en este horario" + contador del calendario desde la base) (botón "Otro turno en este horario" + contador del calendario desde la base)
  - [x] Migración 40 (estado `no_charge`) aplicada y 422 turnos de más de 90 días cerrados (2026-12-07). Ver bitácora.
  - [x] Migración 41 aplicada (2026-12-07) y API legacy usando `sp_sync_appointment_payment_status` (PR #769)
  - [x] Migración 42 (cola `pending_reviews`, ventana 90 días) aplicada en producción el 2026-12-07: 25 avisos abiertos (13 de pago, 12 turnos pasados sin cerrar). `event_scheduler` encendido a mano: se apaga si se reinicia la base
  - [x] `event_scheduler` persistente (2026-12-07): PR #782 (compose con `--event-scheduler=ON`) desplegado y `legacy-db` recreada; respaldo `pre_scheduler_2026-12-07_150105.sql.gz`
  - [x] Endpoints `/api/reviews` y pantalla "Para revisar" en el legacy (PR #772). Se ocultan solos hasta que la 42 esté aplicada
  - [x] Migración 43 aplicada en producción (2026-12-07): los avisos no se pueden "dejar como están". App legacy sin el botón (PR #776)
  - [x] Migración 44 aplicada (2026-12-07): deudores en la lista hasta que paguen. App legacy: solo "Ver turno" + filtro Deudores (PR #777). Cola: 10 deudores ($645.000) y 12 turnos pasados sin cerrar
  - [x] "Pagar" desde el turno — **migración 45 aplicada en producción 2026-12-07** (respaldo `pre_45_2026-12-07_103812.sql.gz`, turnos y cobros sin cambios, cola igual: 10 deudores, 0 deudas de institución); PR #778 mergeado y desplegado en la RPi el mismo día: migración 45 (`fn_appointment_patient_pending`, `fn_appointment_institution_pending`, `sp_pay_appointment_debt`, `sp_pay_institution_debt`; deudor = el paciente debe; aviso nuevo `institution_debt`) + PR https://github.com/jmro-dev/secretary-app/pull/778 (modal de cobro del turno, el cobro clásico ya no borra la parte de la institución, precio con institución, filtro "Deudas de instituciones"). Orden: `Claude outputs/aplicar_45.sh` (vista previa → `ejecutar`) y después mergear el PR. Revisar en la vista previa la sección "pendientes con institución Y paciente cargado" (posible parte del paciente mal marcada)
  - [ ] **Finanzas** (diagnóstico `db/analysis/finanzas-diagnostico.md`, 2026-12-07): la caja se calculaba con las últimas 1000 transacciones (doctora 10: efectivo real $290.000 vs pantalla $70.000); "Corregir duplicados" borra todos los cierres del grupo (no usar). Migración 46 **aplicada en producción** 2026-12-07 (caja y deudas OK; días sin cerrar mal planteados). Migración 47 (entregas a lo más viejo primero, `sp_close_cash_until`) **aplicada en producción** 2026-12-07 (días sin cerrar = caja). Las entregas anteriores se hicieron pero no todas se registraron (el arqueo no se usaba): ajuste de arqueo hasta el 06/12 para empezar en 0 el 07/12 (`ajustar_arqueo_2026_12_07.sh`, **aplicado**: transacciones 4659 y 4660, caja en $0). PR de API + pantalla **mergeado y desplegado** 2026-12-07 (jmro-dev/secretary-app#779: caja de la base, cerrar "hasta tal día", entregar monto, anular con motivo, lista paginada; sin "Corregir duplicados" ni "Resetear día"). Migración 48 (reglas fijas en transactions + anular pendientes que no corresponden) **aplicada en producción** 2026-12-07 (346 pendientes anulados, $20,5 M; deuda real $705.000 sin cambios). Pendiente aparte: objetos viejos sin uso: 3 vistas se borran con la migración 51; los otros los usa la app nueva y quedan hasta decidir si se pasa a ella; 25 pendientes sin vínculo ($1,3 M) para revisar a mano.
  - [x] (problema original) "Pagar" desde el turno ignora lo que ya tiene cargado: toma el precio de lista del médico y crea un cobro nuevo (ej. turno 3234: pagó $40.000 en parte y le queda $40.000 pendiente, pero el modal ofrece $80.000). Además el precio del modal no considera la institución del turno ni del paciente: un paciente de institución vería el precio completo en vez de su parte. Arreglo: cobrar el pendiente del turno (sp por turno, basado en proc_pay_patient_debt) y mostrar aparte la parte de la institución
  - [x] 4 turnos futuros marcados como deuda (Dic 2026 – Feb 2027) corregidos a `pending` (2026-12-07); sus avisos se cerraron solos. Quedan en la cola 9 de pago y 12 turnos pasados sin cerrar
  - [x] Cerrados 141 turnos importados sin gestionar (2026-12-07): 46 `completed/paid`, 95 `cancelled/no_charge`. Quedan 12 pasados sin cerrar para la cola
  - [x] 21 cancelados/suspendidos/ausentes de ≤90 días con estado de pago vacío → `no_charge` (2026-12-07). Atendidos sin pago ≤90 días (10): a la cola, decide la secretaría
  - Detalle completo, reglas acordadas y dependencias de API/front: `db/analysis/bitacora-2026-12.md`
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
   - Migración 51 (reemplaza a la 37, sin la purga de `transaction_audits`)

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