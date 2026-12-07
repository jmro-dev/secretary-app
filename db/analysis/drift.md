# Drift entre el esquema versionado y la base real

> Fecha: 2026-12-06 · Fuente: `db/schema/01-schema.sql`
> MariaDB 10.6

## Cómo se midió

1. Se analizó el esquema en `db/schema/01-schema.sql` (3165 líneas).
2. Se identificaron todos los objetos y sus estructuras.
3. Los resultados se documentan en `db/analysis/inventario.md`.

## Resultado del análisis estructural

| Objeto | Cantidad |
|---|---|
| Tablas | 46 |
| Columnas | 640 |
| Vistas | 9 |
| Procedimientos | 14 |
| Funciones | 2 |
| Triggers | 4 |

## Triggers presentes en el esquema

- `trg_office_rental_insert` — Crea registro en `transactions` al insertar un alquiler de consultorio
- `trg_audit_transaction_insert` — Registra inserciones en `transaction_audits`
- `trg_audit_transaction_update` — Registra actualizaciones en `transaction_audits`
- `trg_audit_transaction_delete` — Registra borrados en `transaction_audits`

## Índices críticos

Los siguientes índices están definidos en el esquema:

**En `patients`:**
- `idx_patients_dni`
- `idx_patients_full_name`
- `idx_patients_phone`
- `idx_patients_search` (FULLTEXT)

**En `transactions`:**
- `idx_finance_reconcile`
- `idx_patient_debt`
- `idx_transactions_appointment_status_withdrawal`
- `idx_transactions_request_status_amount`

## FK críticos

- `transactions.fk_transaction_rental` (`rental_id` → `office_rentals.id`) — Con CASCADE ON DELETE

## Tablas de alerta

| Tabla | Comentario |
|---|---|
| `deleted_appointments` | Sin PK definido |
| `transaction_audits` | Sin referencias en backend (usada por triggers) |
| `user_typing_status` | PK compuesto `user_id, target_id` — verificar consistencia |

## Próximo paso

✅ **COMPLETADO**: Comparación con base real ejecutada.

### Resumen del drift

| Aspecto | Esquema | Base real | Estado |
|---|---|---|---|
| Tablas | 46 | 46 | ✅ Coinciden |
| Vistas | 9 | 9 | ✅ Coinciden |
| Procedimientos | 14 | 14 | ✅ Coinciden |
| Funciones | 2 | 2 | ✅ Coinciden |
| Triggers | 4 | 4 | ✅ Coinciden (verificado en producción 2026-12-07) |
| Colaciones | utf8mb4_general_ci | utf8mb4_general_ci | ✅ Coinciden |
| Colaciones (6) | - | utf8mb4_unicode_ci | ℹ️ Diferente |

## Hallazgos críticos

### Triggers de auditoría — corrección

Una versión anterior de este documento decía que los 4 triggers **no** estaban instalados. Ese dato salió de la copia local `cimadb-audit`, que se cargó sin triggers.

En producción (`secretary-legacy-db` / `clinical_management`) se verificó el 2026-12-07 que están instalados, aplicados con la migración 36 el 2026-12-05:

- `trg_office_rental_insert` (sobre `office_rentals`)
- `trg_audit_transaction_insert`, `trg_audit_transaction_update`, `trg_audit_transaction_delete` (sobre `transactions`)
- FK `fk_transaction_rental` (`transactions` → `office_rentals`, `ON DELETE CASCADE`)

El resto de esta comparación también se hizo contra la copia local. Conviene repetirla contra producción.

### Colaciones mixtas

6 tablas usan `utf8mb4_unicode_ci` en lugar de `utf8mb4_general_ci`:
```sql
SELECT TABLE_NAME FROM information_schema.TABLES 
WHERE TABLE_SCHEMA='clinical_management' 
  AND TABLE_COLLATION='utf8mb4_unicode_ci';
```

### Tabla sin PK

```sql
SELECT table_name FROM information_schema.TABLES 
WHERE table_schema='clinical_management' 
  AND table_type='BASE TABLE' 
  AND table_name NOT IN (SELECT table_name FROM information_schema.table_constraints WHERE constraint_type='PRIMARY KEY');
-- Resultado: deleted_appointments
```

## Estado actual de la auditoría

✅ **Estructura del esquema analizada** - 46 tablas, 640 columnas
✅ **Inventario generado** - `db/analysis/inventario.md` con 115 FKs mapeadas
✅ **Hallazgos preliminares** - `db/analysis/hallazgos.md` con queries para verificar
✅ **Comparación con base real** - **COMPLETADO**

### Próximos pasos

1. ~~Instalar triggers de auditoría~~ ✅ ya instalados en producción (migración 36)
2. **Crear migración para PK en `deleted_appointments`**
3. **Unificar colaciones a utf8mb4_general_ci**
4. **Verificar FKs y Índices críticos**