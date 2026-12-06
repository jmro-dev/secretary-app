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

Comparar con la base real ejecutando:

```bash
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/01-conteos.sql
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/04-estructura.sql
```

Verificar que los triggers, índices y FKs coincidan con el esquema versionado.

## Estado actual de la auditoría

✅ **Estructura del esquema analizada** - 46 tablas, 640 columnas
✅ **Inventario generado** - `db/analysis/inventario.md` con 115 FKs mapeadas
✅ **Hallazgos preliminares** - `db/analysis/hallazgos.md` con queries para verificar

🕒 **Pendiente**: Comparación con base real para validar drift