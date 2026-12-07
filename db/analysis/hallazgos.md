# Hallazgos de auditoría — base de datos

> Generado a partir de `db/analysis/queries/*.sql`. Solo lectura.
> Cada hallazgo queda `PENDIENTE` hasta que ejecutes las queries y actualices los resultados.
>
> La sección **Resultados en producción (2026-12-07)** es la fuente vigente. El resto del documento salió el 2026-12-06 de la copia local `cimadb-audit`; donde difiera, manda la sección de producción.

## Resultados en producción (2026-12-07)

Queries 01–06 corridas con `Claude outputs/run_audit_queries.sh` contra `secretary-legacy-db` / `clinical_management`. Solo números; los resultados crudos quedan fuera del repo (`~/audit_out_secretary/`).

> La 02 se cortó en `messages->users` (la columna es `sender_id`/`recipient_id`, no `user_id`). La 03 repite esas queries ya corregidas, así que no falta ningún resultado.

### Confirmado en producción

| Hallazgo | Producción | Detalle |
|---|---:|---|
| Citas sin paciente | ~~67~~ → **0** ✅ | **Resuelto 2026-12-07:** respaldadas, archivadas en `deleted_appointments` y borradas (`Claude outputs/borrar_turnos_sin_paciente.sh`). Citas: 2089 → 2022. Los 66 eventos de Google quedaron en el calendario del doctor (pasados). Antes del borrado: | Todas sin paciente (sin doctor: 0). 61 `pending`, 4 `absent`, 1 `cancelled`, 1 `suspended`. Fechas 2025-12-12 → 2026-03-24. **66 de 67 tienen `google_event_id`**: probablemente entraron por la sincronización con Google Calendar sin paciente vinculado. Ninguno de esos pacientes está en `recycle_bin`. |
| Pacientes sin DNI | 3192 de 3350 | 95%. Esperable: la lista de pacientes se importó sin DNI y el DNI se completa a mano en la app cuando se contacta al paciente. No es un defecto; no forzar `NOT NULL`. |
| DNI duplicados | **3 grupos** | Revisar a mano |
| Pacientes sin teléfono | 151 | |
| `deleted_appointments` sin PK | sí | Además, 22 de sus 23 filas apuntan a pacientes inexistentes |
| Triggers de auditoría | 4 de 4 | Instalados el 2026-12-05 (migración 36). `transaction_audits` tiene 0 filas: no hubo altas/cambios de transacciones desde entonces, o los triggers no disparan. Verificar con el próximo movimiento. |

> **2026-12-07:** aplicadas en producción la migración 38 (índice único `uq_appointments_doctor_active_slot`) y la 39 (`sp_book_appointment` rechaza turnos sin paciente). Ya no se pueden crear turnos activos duplicados ni turnos sin paciente.

### Nuevos (no estaban en la auditoría de la copia)

| Hallazgo | Filas | Lectura |
|---|---:|---|
| Turnos en el mismo horario (doctor + fecha) | 78 grupos / 522 citas → **1 grupo activo** | **2026-12-07:** 12 grupos activos (390 citas del doctor 10) venían de la migración de datos del 2026-11-18 08:40:50, que dejó turnos de mar–abr 2026 a las 09:00/12:00. Se borraron 379 sin cobros ni recetas (respaldo local, archivados en `deleted_appointments`; citas 2022 → 1643). Queda 2026-04-13 09:00 (turnos 1346 y 1334, ambos con receta). Antes: | 76 grupos con pacientes distintos (doble reserva), 2 con el mismo paciente (duplicado). Todos en 2026. Ninguno a futuro confirmado. |
| Tokens de acceso de paciente huérfanos | 58 | Todos expirados (2026). Limpiables. |
| Tokens expirados en total | 109 pacientes / 41 recetas sin usar | Limpieza periódica |
| `phone_numbers` de pacientes inexistentes | 10 | |
| Factura sin transacción | 1 | `transaction_id` NULL, comprobante tipo 11, $55.000 |
| Transacciones sin cita/pedido/alquiler | 383 | 313 son retiros (esperable). Revisar 46 `income_patient` (25 pendientes) y 22 `income_appointment` sin vínculo. 2 `expense_general`. |
| Transacciones con monto ≤ 0 | 30 | Coinciden con las 30 `bonified` ($0). Esperable. |
| `google_sync_queue` pendiente | 21 | Con 3–4 días de antigüedad. **Posible sincronización con Google trabada.** |
| `recycle_bin` expirado | 48 | 18 patient, 18 `medical_request` + 9 `medical_requests` (dos nombres para la misma entidad), 3 doctor |

### Estructura

- Tablas sin PK: solo `deleted_appointments`.
- Collation: 40 tablas `utf8mb4_general_ci`, 6 `utf8mb4_unicode_ci` (`clinic_knowledge_documents` y las 5 `price_*`).
- Rutinas: 16 con `SQL SECURITY DEFINER`; definer `root@localhost` (14) y **`root@%` (2)**. Vistas: 9 con `root@localhost`.
- 37 columnas `*_id` sin FK (incluye vistas). Las relevantes en tablas: `appointments.institution_id`, `google_sync_queue.appointment_id/doctor_id`, `whatsapp_pending_bookings.appointment_id`, `transaction_audits.transaction_id`, `price_*.user_id`.

---

## Ejecutar las queries

Primero obtén la contraseña de MariaDB:
```bash
# Contenedor local (audit)
docker exec cimadb-audit mariadb -u root -p clinical_management

# Producción (RPi): contenedor secretary-legacy-db
ssh -t cima-rpi-public 'docker exec -it secretary-legacy-db mariadb -u root -p clinical_management'
```

Alternativamente, usa el script de ayuda:
```bash
./db/analysis/execute_all_queries.sh
```

---

## 1. Conteos de filas por tabla

Hallazgos detectados por queries en `01-conteos.sql`:

| Tabla | Filas | Estado |
|---|---|---|
| active_holidays | 28 | ✅ VERIFICADO |
| appointments | 2089 | ✅ VERIFICADO |
| audit_logs | 146 | ✅ VERIFICADO |
| cash_box_balancings | 1 | ✅ VERIFICADO |
| clinic_knowledge_documents | 2 | ✅ VERIFICADO |
| consultorios | 0 | ✅ VERIFICADO |
| doctors | 2 | ✅ VERIFICADO |
| doctor_integrations | 0 | ✅ VERIFICADO |
| doctor_schedules | 4 | ✅ VERIFICADO |
| inpatient_appointments | 0 | ✅ VERIFICADO |
| institutions | 1 | ✅ VERIFICADO |
| inpatients | 0 | ✅ VERIFICADO |
| invoices | 2 | ✅ VERIFICADO |
| medical_requests | 238 | ✅ VERIFICADO |
| medical_request_items | 179 | ✅ VERIFICADO |
| messages | 0 | ✅ VERIFICADO |
| office_rentals | 0 | ✅ VERIFICADO |
| patients | 3350 | ✅ VERIFICADO |
| patient_access_tokens | 0 | ✅ VERIFICADO |
| patient_doctors | 1 | ✅ VERIFICADO |
| patient_files | 1 | ✅ VERIFICADO |
| patient_medications | 145 | ✅ VERIFICADO |
| patient_statistics | 1 | ✅ VERIFICADO |
| phone_numbers | 3350 | ✅ VERIFICADO |
| prescriptions | 2 | ✅ VERIFICADO |
| prescription_items | 2 | ✅ VERIFICADO |
| prescriptions_requests | 5 | ✅ VERIFICADO |
| transactions | 2134 | ✅ VERIFICADO |
| transaction_audits | 0 | ✅ VERIFICADO |
| users | 3357 | ✅ VERIFICADO |

---

## 2. Integridad referencial (huérfanos)

Hallazgos detectados por queries en `02-integridad.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| appointments->patients (huérfanos) | **67** | ⚠️ REQUIERE ACCIÓN |
| appointments->doctors (huérfanos) | 0 | ✅ OK |
| transactions->appointments (huérfanos) | 0 | ✅ OK |
| transactions->requests (huérfanos) | 0 | ✅ OK |
| transactions->rentals (FK faltante) | 0 | ✅ OK |
| transactions->doctors (huérfanos) | 0 | ✅ OK |
| medical_requests->patients | Verificar | PENDIENTE |
| medical_requests->doctors | Verificar | PENDIENTE |

### Hallazgo crítico: 67 citas huérfanas

67 registros en `appointments` no tienen paciente vinculado. Esto puede ser:
- Citas canceladas con paciente eliminado
- Datos corruptos
- Race condition en borrado

### Queries para verificar

```sql
-- appointments huérfanos (sin patient ni doctor)
SELECT COUNT(*) AS orphan_count
FROM appointments a
LEFT JOIN patients p ON a.patient_id = p.id
LEFT JOIN doctors d ON a.doctor_id = d.id
WHERE p.id IS NULL OR d.id IS NULL;

-- Transacciones sin referencia válida
SELECT COUNT(*) AS orphan_transactions
FROM transactions t
LEFT JOIN appointments a ON t.appointment_id = a.id
LEFT JOIN medical_requests r ON t.request_id = r.id
LEFT JOIN office_rentals o ON t.rental_id = o.id
WHERE (t.appointment_id IS NOT NULL AND a.id IS NULL)
   OR (t.request_id IS NOT NULL AND r.id IS NULL)
   OR (t.rental_id IS NOT NULL AND o.id IS NULL);
```

---

## 3. Duplicados y datos inconsistentes

Hallazgos detectados por queries en `02-integridad.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| Pacientes sin DNI | 3192 | ℹ️ Esperable (importación sin DNI, se completa a mano) |
| DNI duplicado (grupos) | **3 grupos** | ⚠️ REQUIERE ACCIÓN |
| Pacientes sin teléfono | Verificar | PENDIENTE |
| Pacientes sin full_name | Verificar | PENDIENTE |
| Usuarios con username duplicado | Verificar | PENDIENTE |
| Transacciones amount <= 0 | Verificar | PENDIENTE |
| Tokens paciente expirados | Verificar | PENDIENTE |

### Hallazgos críticos

1. 3192 pacientes sin DNI (95% de 3350) - Esperable: la lista de pacientes se importó sin DNI y el DNI se completa a mano en la app cuando se contacta al paciente. No es un defecto; no forzar `NOT NULL`.
2. **3 grupos de DNIs duplicados** - Posible conflicto de identidad

### Queries para verificar

```sql
-- Pacientes sin DNI
SELECT COUNT(*) AS count_no_dni FROM patients WHERE dni IS NULL OR TRIM(dni)='';

-- DNI duplicado
SELECT dni, COUNT(*) as dup_count FROM patients 
WHERE dni IS NOT NULL AND TRIM(dni)<>''
GROUP BY dni HAVING COUNT(*) > 1;

-- Tokens paciente expirados
SELECT COUNT(*) FROM patient_access_tokens WHERE expires_at IS NOT NULL AND expires_at < NOW();
```

---

## 4. Slots de turnos duplicados

Hallazgos detectados por `06-detalles-slots.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| Slots duplicados (misma fecha/hora/consultorio) | Verificar | PENDIENTE |
| Duplicados con pacientes distintos | Verificar | PENDIENTE |
| Slots duplicados futuros | Verificar | PENDIENTE |

### Query para verificar

```sql
-- Slots duplicados por fecha/hora/consultorio
SELECT date, time, consultorio_id, COUNT(*) as dup_count
FROM appointable_slots
GROUP BY date, time, consultorio_id
HAVING COUNT(*) > 1;
```

---

## 5. Estructura de la base

Hallazgos detectados por `04-estructura.sql`:

| Chequeo | Resultado | Estado |
|---|---|---|
| Tablas sin PK o clave única | `deleted_appointments` | ⚠️ REQUIERE ACCIÓN |
| Columnas _id sin FK (posibles) | Verificar | PENDIENTE |
| Colaciones mixtas (unicode_ci vs general_ci) | Verificar | PENDIENTE |
| Rutinas con DEFINER=root@localhost | Verificar | PENDIENTE |

### Hallazgo crítico: Tabla sin PK

La tabla `deleted_appointments` carece de PRIMARY KEY, lo que puede causar:
- Duplicados
- Problemas de performance
- Dificultad para auditoría

### Queries para verificar

```sql
-- Tablas sin PK definido
SELECT t.table_name 
FROM information_schema.tables t 
LEFT JOIN information_schema.table_constraints tc 
  ON tc.table_schema=t.table_schema AND tc.table_name=t.table_name 
  AND tc.constraint_type='PRIMARY KEY'
WHERE t.table_schema='clinical_management' 
  AND t.table_type='BASE TABLE' 
  AND tc.constraint_name IS NULL;
```

---

## 6. Transacciones sin vinculo

Hallazgos detectados por `02-integridad.sql` y `06-detalles-slots.sql`:

| Chequeo | Resultado | Estado |
|---|---|---|
| Transacciones sin appointment/request/rental | 0 | ✅ OK |
| Transacciones por tipo y estado | Verificar | PENDIENTE |

---

## 7. Señales de la base versionada

Basado en `db/analysis/inventario.md`:

### Tablas críticas para revisar

| Tabla | Comentario |
|---|---|
| `deleted_appointments` | Sin PK, sin referencias en backend |
| `transaction_audits` | Sin referencias en backend (usada por triggers de auditoría) |
| `user_typing_status` | PK compuesto `user_id, target_id` - verificar consistencia |

### Triggers de auditoría detectados

⚠️  **IMPORTANTE**: La base `clinical_management` **NO tiene triggers** instalados. Los esperados son:
- `trg_office_rental_insert` - Sincroniza alquileres con transacciones
- `trg_audit_transaction_insert` - Audita inserciones
- `trg_audit_transaction_update` - Audita actualizaciones  
- `trg_audit_transaction_delete` - Audita borrados

### FK críticos con CASCADE

- `transactions.rental_id` → `office_rentals.id` (ON DELETE CASCADE)

---

## Resumen de hallazgos

### Alta prioridad (medido en copia local, reconfirmar en producción)
1. **67 citas huérfanas** - la query cuenta sin paciente **o** sin doctor; separar los casos
2. ~~3192 pacientes sin DNI~~ - esperable, se completa a mano al contactar al paciente
3. **3 DNIs duplicados** - conflictos de identidad
4. **Tabla `deleted_appointments` sin PK** - riesgo de duplicados

### Media prioridad
- Verificar columnas `_id` sin FK
- Verificar colaciones de tablas
- Verificar rutinas con DEFINER=root@localhost

### Baja prioridad
- Verificar slots duplicados
- Verificar tokens expirados

---

## Próximos pasos

1. ✅ Ejecutar queries de conteo - **COMPLETADO**
2. ✅ Identificar hallazgos críticos - **COMPLETADO**
3. Ejecutar queries restantes para completitud:
   ```bash
   docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/03-integridad-resto.sql
   docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/04-estructura.sql
   docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/05-detalles.sql
   docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/06-detalles-slots.sql
   ```
4. ✅ Triggers de auditoría activos en producción (verificado 2026-12-07)
5. ✅ Índices de la migración 36 presentes en producción
6. Re-correr 01–06 contra producción: `bash "Claude outputs/run_audit_queries.sh"`
7. Corregir hallazgos (migraciones, desde la 38)