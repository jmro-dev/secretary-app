# Reglas de negocio — base de datos

> Generado a partir de `db/schema/01-schema.sql`. Cada regla está trazable a una tabla, vista, trigger o procedimiento.

## Índice de reglas

1. [Turnos/Medical Appointments](#1-medical-appointments-turnos)
2. [Pacientes/Patients](#2-patients-pacientes)
3. [Médicos/Doctors](#3-doctors-medicos)
4. [Transacciones](#4-transactions)
5. [Pagos y facturación](#5-pagos-y-facturacion)
6. [Alquileres de consultorio](#6-alquileres-de-consultorio)
7. [Auditoría](#7-auditoria)
8. [Búsquedas y vistas](#8-busquedas-y-vistas)

---

## 1. Medical Appointments (Turnos)

### Tabla `appointments`

**Regla 1.1** - Estado de turno
```
status ∈ {'pending','confirmed','completed','cancelled','suspended','absent','rescheduled','arrived','reserved'}
```
Definido como columna `status` ENUM. Valor por defecto: `'pending'`.

**Regla 1.2** - Estado de pago del turno  
```
payment_status ∈ {'pending','paid','debt','partial'}
```
Valor por defecto: `'pending'`. Sincronizado vía `sp_sync_appointment_payment_status`.

**Regla 1.3** - Turno bonificado
```
If cost = 0 OR bonified = 1 THEN payment_status = 'paid' AND is_paid = 1
```
Implementado en `sp_mark_as_bonified`.

**Regla 1.4** - Costos y pagos
- `cost` decimal(10,2) DEFAULT 0.00
- `is_paid` tinyint(1) DEFAULT 0
- `bonified` tinyint(1) DEFAULT 0

### Tabla `appointable_slots` (slots de turnos)

**Regla 1.5** - Generación de slots
- Duración configurable (minutos)
- Soporta horas extraordinarias (out_of_hours)
- Generado por `sp_get_free_slots`

---

## 2. Patients (Pacientes)

### Tabla `patients`

**Regla 2.1** - Identidad única
- DNI es único por institución (`idx_patients_dni`)
- `full_name` calculado automáticamente

**Regla 2.2** - Deuda calculada
- `total_debt_calculated` calculado de transacciones pendientes
- `debt_status`: 'green' si deuda ≤ 0, 'red' si > 20000 o > 30 días, 'yellow' en otro caso

**Regla 2.3** - Calificaciones
- `financial_rating`: 1-5 según deuda (5 = ≤ 0, 1 = > 10000)
- `behavior_rating`: 1-5 calculado de citas asistidas/menos

**Regla 2.4** - Relaciones
- `user_id` → `users.id` (propietario del paciente)
- `institution_id` → `institutions.id`

### Tabla `phone_numbers`

**Regla 2.5** - Múltiples teléfonos
- Un paciente puede tener múltiples teléfonos
- `phone_number` UNIQUE por paciente

---

## 3. Doctors (Médicos)

### Tabla `doctors`

**Regla 3.1** - Relación usuario
- Cada médico tiene un `user_id` → `users.id`
- Campos AFIP: `afip_cuit`

**Regla 3.2** - Disponibilidad
- Turnos obtenidos de `sp_get_free_slots`
- Considera: horarios, citas existentes, slots de break

---

## 4. Transactions (Transacciones)

### Tabla `transactions`

**Regla 4.1** - Tipos de transacción
```
type ∈ {'income','expense','income_rental','income_bonified',...}
```

**Regla 4.2** - Estado de pago
```
status ∈ {'pending','paid','debt','partial'}
method ∈ {'cash','card','transfer','bonified','on_account'}
```

**Regla 4.3** - FK críticos con CASCADE
- `rental_id` → `office_rentals.id` (ON DELETE CASCADE)

**Regla 4.4** - Payment method mapping
- Si `amount = 0` y método no es 'bonified' → se marca como 'bonified'

### Trigger `trg_audit_transaction_*`

**Regla 4.5** - Registro de auditoría
- Toda inserción, actualización o borrado de `transactions` se registra en `transaction_audits`
- Incluye: `old_status`, `new_status`, `changed_at`

---

## 5. Pagos y Facturación

### Tabla `invoices`

**Regla 5.1** - Facturación vinculada
- Cada transacción puede generar 0 o 1 factura
- CAE obligatorio para facturas validadas

### Procedimiento `sp_sync_appointment_payment_status`

**Regla 5.2** - Sincronización automática de pagos

```
IF total_rows = 0 THEN status = 'pending'
ELSEIF bonified_count = total_rows THEN status = 'paid'
ELSEIF pending_amount > 0 AND paid_amount > 0 THEN status = 'partial'
ELSEIF paid_amount >= cost THEN status = 'paid'
ELSEIF paid_amount > 0 THEN status = 'partial'
ELSE status = 'pending'
```

### Procedimiento `sp_mark_as_bonified`

**Regla 5.3** - Bonificación

```
tipo = 'appointment' → actualiza transactions y appointments
tipo = 'prescription' → actualiza transactions (request_id)
```

---

## 6. Alquileres de Consultorio (Office Rentals)

### Tabla `office_rentals`

**Regla 6.1** - Modelo de negocio
- Un médico alquila un consultorio por una fecha y horario
- `cost` es el precio del alquiler

### Trigger `trg_office_rental_insert`

**Regla 6.2** - Transacción automática

Al insertar un alquiler, se crea automáticamente una transacción:
- `type = 'income_rental'`
- `status = 'paid'` si `cost = 0`, sino `'pending'`
- `method = 'bonified'` si `cost = 0`, sino `'on_account'`
- `is_withdrawal = 0`

---

## 7. Auditoría

### Tabla `transaction_audits`

**Regla 7.1** - Registro inmutable
- Captura: `old_status`, `new_status`, `changed_by`
- Usada por triggers `trg_audit_transaction_insert/update/delete`
- NO cuenta referencias en backend (es tabla de log)

### Tabla `audit_logs`

**Regla 7.2** - Logs de usuario
- Registra acciones del sistema
- `ip_address` para auditoría de acceso

---

## 8. Búsquedas y Vistas

### Vista `v_appointment_details`

**Regla 8.1** - Vista consolidada de turnos
Incluye:
- Datos básicos de turno
- Información de paciente y médico
- Datos financieros calculados
- Estado de pago consolidado
- Total de citas del paciente (attended_appointments)

### Vista `view_patient_balances`

**Regla 8.2** - Deuda del paciente
- `total_debt_calculated`: suma de transacciones pendientes
- `debt_status`: 'green'/'yellow'/'red' según deuda y antigüedad

### Vista `view_doctor_financial_health`

**Regla 8.3** - Salud financiera del médico
- `total_collected`: ingresos netos
- `total_debt`: deudas pendientes
- `collection_rate_percent`: % de cobrado vs facturable
- `avg_days_to_collect`: promedio de días para cobrar

---

## Tablas críticas sin PK

### Tabla `deleted_appointments`

| Campo | Tipo | Observación |
|---|---|---|
| `id` | int(11) NOT NULL DEFAULT 0 | Sin AUTO_INCREMENT |
|  |  | Sin PRIMARY KEY |

**Impacto**: Puede causar duplicados si no se controla la lógica de inserción.

---

## Índices críticos

| Tabla | Índice | Uso |
|---|---|---|
| `patients` | `idx_patients_search` (FULLTEXT) | Búsqueda por DNI/nombre |
| `patients` | `idx_patients_phone` | Búsqueda por teléfono |
| `transactions` | `idx_finance_reconcile` | Reconciliación diaria |
| `transactions` | `idx_patient_debt` | Reportes de deuda |

---

## Procedimientos clave

| Procedimiento | Propósito |
|---|---|
| `sp_get_free_slots` | Calcular slots disponibles |
| `sp_book_appointment` | Reservar turno con validaciones |
| `sp_apply_price_increase` | Aplicar aumento de precios |
| `sp_sync_appointment_payment_status` | Sincronizar pago |
| `sp_sync_rental_payment_status` | Actualizar is_paid de alquileres |
| `sp_search_patients` | Búsqueda con filtros avanzados |
| `sp_search_appointments` | Búsqueda con paginación |