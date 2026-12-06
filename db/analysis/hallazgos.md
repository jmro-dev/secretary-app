# Hallazgos de auditoría — base de datos

> Generado a partir de `db/analysis/queries/*.sql`. Solo lectura.
> Cada hallazgo queda `PENDIENTE` hasta que definas la acción.

## Resumen

| Severidad | Conteo |
|---|---|
| Alta | - |
| Media | - |
| Baja | - |

> Nota: Los hallazgos específicos dependen del contenido real de la base. Ver queries en `db/analysis/queries/`.

---

## 1. Integridad referencial

Hallazgos detectados por queries en `02-integridad.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| appointments->patients | Verificar | PENDIENTE |
| appointments->doctors | Verificar | PENDIENTE |
| transactions->appointments | Verificar | PENDIENTE |
| transactions->rentals | Verificar con FK | PENDIENTE |
| medical_requests->patients | Verificar | PENDIENTE |
| patient_access_tokens->patients | Verificar | PENDIENTE |

### Ejecutar para obtener resultados reales

```sql
-- appointments huérfanos (sin patient ni doctor)
SELECT COUNT(*) AS orphan_count
FROM appointments a
LEFT JOIN patients p ON a.patient_id = p.id
LEFT JOIN doctors d ON a.doctor_id = d.id
WHERE p.id IS NULL OR d.id IS NULL;

-- Transacciones sin referencia
SELECT COUNT(*) AS orphan_transactions
FROM transactions t
LEFT JOIN appointments a ON t.appointment_id = a.id
LEFT JOIN medical_requests r ON t.request_id = r.id
LEFT JOIN office_rentals o ON t.rental_id = o.id
WHERE a.id IS NULL AND r.id IS NULL AND o.id IS NULL
  AND t.appointment_id IS NOT NULL OR t.request_id IS NOT NULL OR t.rental_id IS NOT NULL;
```

---

## 2. Duplicados y calidad de datos

Hallazgos detectados por queries en `02-integridad.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| Pacientes sin DNI | Verificar | PENDIENTE |
| DNI duplicado | Verificar | PENDIENTE |
| Pacientes sin teléfono | Verificar | PENDIENTE |

### Consultas para verificar

```sql
-- Pacientes sin DNI
SELECT COUNT(*) AS count_no_dni FROM patients WHERE dni IS NULL OR dni = '';

-- DNI duplicado
SELECT dni, COUNT(*) as dup_count FROM patients 
WHERE dni IS NOT NULL AND dni != ''
GROUP BY dni HAVING COUNT(*) > 1;

-- Pacientes sin teléfono
SELECT COUNT(*) AS count_no_phone FROM patients
LEFT JOIN phone_numbers p ON patients.id = p.patient_id
WHERE p.id IS NULL;
```

---

## 3. Turnos duplicados

Hallazgos detectados por `05-detalles.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| Grupos de slot duplicados | Verificar | PENDIENTE |
| Duplicados con pacientes distintos | Verificar | PENDIENTE |
| Duplicados futuros | Verificar | PENDIENTE |

### Consultas para verificar

```sql
-- Slots duplicados por fecha/hora/consultorio
SELECT date, time, consultorio_id, COUNT(*) as dup_count
FROM appointable_slots
GROUP BY date, time, consultorio_id
HAVING COUNT(*) > 1;

-- Duplicados con pacientes distintos
SELECT slot_id, COUNT(DISTINCT patient_id) as patient_count
FROM slot_patients
GROUP BY slot_id
HAVING COUNT(DISTINCT patient_id) > 1;

-- Duplicados futuros
SELECT date, time, COUNT(*) as dup_count
FROM appointable_slots
WHERE date >= CURDATE()
GROUP BY date, time
HAVING COUNT(*) > 1;
```

---

## 4. Transacciones sin vinculo

Hallazgos detectados por queries en `02-integridad.sql` y `06-detalles-slots.sql`:

| Chequeo | Filas | Estado |
|---|---|---|
| Transacciones sin appointment/request/rental | Verificar | PENDIENTE |
| Transacciones por tipo y estado | Verificar | PENDIENTE |

---

## 5. Estructura

Hallazgos detectados por `04-estructura.sql`:

| Chequeo | Estado |
|---|---|
| Colaciones mixtas (unicode_ci vs general_ci) | PENDIENTE |
| Tablas sin PK o clave única | PENDIENTE |
| Rutinas con DEFINER=root | PENDIENTE |

### Consulta para colaciones

```sql
SELECT TABLE_NAME, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'clinical_management'
  AND TABLE_COLLATION IS NOT NULL
ORDER BY TABLE_COLLATION;
```

### Tabla sin PK

```sql
-- deleted_appointments - tabla sin PK definido en el schema
SELECT COUNT(*) as row_count FROM deleted_appointments;
```

### Rutinas con DEFINER=root

```sql
SELECT ROUTINE_NAME, ROUTINE_TYPE, DEFINER
FROM information_schema.ROUTINES
WHERE ROUTINE_SCHEMA = 'clinical_management'
  AND DEFINER = 'root@localhost';
```

---

## 6. Señales de la base versionada

Basado en `db/analysis/inventario.md`:

### Tablas críticas para revisar

| Tabla | Comentario |
|---|---|
| `deleted_appointments` | Sin PK, sin referencias en backend |
| `transaction_audits` | Sin referencias en backend (usada por triggers de auditoría) |
| `user_typing_status` | PK compuesto `user_id, target_id` - verificar consistencia |

### Triggers de auditoría detectados

- `trg_office_rental_insert` - Sincroniza alquileres con transacciones
- `trg_audit_transaction_insert` - Audita inserciones
- `trg_audit_transaction_update` - Audita actualizaciones  
- `trg_audit_transaction_delete` - Audita borrados

### FK críticos con CASCADE

- `transactions.rental_id` → `office_rentals.id` (ON DELETE CASCADE)

---

## Próximos pasos

1. Ejecutar todas las queries en `db/analysis/queries/` contra la base real
2. Poblar los estados de esta tabla con resultados reales
3. Identificar y corregir huérfanos/duplicados
4. Verificar que los triggers/auditoría estén funcionando
5. Confirmar que los índices críticos existen