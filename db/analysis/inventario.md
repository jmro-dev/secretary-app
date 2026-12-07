# Inventario de la base de datos

> Generado por `db/analysis/generate_inventory.py` a partir de `db/schema/01-schema.sql`. Solo lectura.

| Objeto | Cantidad |
|---|---|
| Tablas | 46 |
| Vistas | 9 |
| Triggers | 4 |
| Procedimientos | 14 |
| Funciones | 2 |

## Tablas

| Tabla | Columnas | PK | FKs salientes | Únicos | Refs. backend |
|---|---:|---|---|---:|---:|
| `active_holidays` | 4 | `id` | — | 1 | 5 |
| `appointments` | 23 | `id` | consultorios, doctors, patients | 0 | 187 |
| `audit_logs` | 7 | `id` | users | 0 | 4 |
| `cash_box_balancings` | 11 | `id` | institutions, users | 0 | 1 |
| `clinic_knowledge_documents` | 9 | `id` | — | 1 | 6 |
| `consultorios` | 4 | `id` | — | 0 | 4 |
| `deleted_appointments` | 17 | — | — | 0 | 0 |
| `doctor_integrations` | 10 | `id` | doctors | 1 | 9 |
| `doctor_schedules` | 9 | `id` | doctors | 0 | 6 |
| `doctors` | 38 | `id` | users | 0 | 146 |
| `google_sync_queue` | 10 | `id` | — | 0 | 5 |
| `institutions` | 6 | `id` | — | 0 | 59 |
| `insurances` | 16 | `id` | — | 0 | 15 |
| `invoices` | 9 | `id` | transactions | 0 | 4 |
| `medical_licenses` | 7 | `id` | appointments | 0 | 8 |
| `medical_request_items` | 10 | `id` | medical_requests, vademecum | 0 | 4 |
| `medical_requests` | 16 | `id` | doctors, patients, users | 0 | 33 |
| `messages` | 10 | `id` | users | 0 | 32 |
| `office_rentals` | 8 | `id` | consultorios, doctors | 0 | 3 |
| `overwritten_reservations` | 6 | `id` | doctors, patients | 0 | 3 |
| `patient_access_tokens` | 5 | `id` | patients | 1 | 4 |
| `patient_doctors` | 4 | `id` | doctors, patients | 1 | 14 |
| `patient_files` | 8 | `id` | patients, users | 0 | 7 |
| `patient_medications` | 21 | `id` | patients, users, vademecum | 0 | 15 |
| `patient_statistics` | 6 | `id` | — | 1 | 4 |
| `patients` | 34 | `id` | institutions, insurances, users | 0 | 139 |
| `phone_numbers` | 7 | `id` | — | 0 | 10 |
| `prescription_items` | 13 | `id` | prescriptions, vademecum | 0 | 3 |
| `prescription_request_tokens` | 7 | `id` | doctors, patients | 1 | 4 |
| `prescriptions` | 7 | `id` | appointments | 0 | 30 |
| `price_adjustment_ledger` | 20 | `id` | price_adjustment_periods | 1 | 19 |
| `price_adjustment_periods` | 5 | `period` | — | 0 | 13 |
| `price_changes` | 16 | `id` | — | 1 | 44 |
| `price_closing_summaries` | 5 | `year` | — | 0 | 6 |
| `price_variation_notices` | 8 | `id` | appointments | 1 | 10 |
| `recently_freed_slots` | 4 | `id` | doctors | 0 | 2 |
| `recycle_bin` | 9 | `id` | — | 0 | 10 |
| `secretaries` | 9 | `id` | users | 0 | 36 |
| `system_settings` | 3 | `setting_key` | — | 0 | 8 |
| `transaction_audits` | 9 | `audit_id` | — | 0 | 0 |
| `transactions` | 15 | `id` | appointments, doctors, institutions, medical_requests, office_rentals, users | 0 | 97 |
| `user_typing_status` | 3 | `user_id, target_id` | users | 0 | 2 |
| `users` | 14 | `id` | — | 1 | 94 |
| `vademecum` | 9 | `id` | — | 0 | 10 |
| `whatsapp_messages` | 8 | `id` | patients | 1 | 13 |
| `whatsapp_pending_bookings` | 18 | `id` | doctors, patients | 0 | 15 |

## Relaciones (FK)

- `appointments.patient_id` → `patients.id`
- `appointments.doctor_id` → `doctors.id`
- `appointments.consultorio_id` → `consultorios.id`
- `audit_logs.user_id` → `users.id`
- `cash_box_balancings.institution_id` → `institutions.id`
- `cash_box_balancings.closed_by_user_id` → `users.id`
- `doctor_integrations.doctor_id` → `doctors.id`
- `doctor_schedules.doctor_id` → `doctors.id`
- `doctors.user_id` → `users.id`
- `invoices.transaction_id` → `transactions.id`
- `medical_licenses.appointment_id` → `appointments.id`
- `medical_request_items.vademecum_id` → `vademecum.id`
- `medical_request_items.request_id` → `medical_requests.id`
- `medical_requests.patient_id` → `patients.id`
- `medical_requests.doctor_id` → `doctors.id`
- `medical_requests.secretary_id` → `users.id`
- `messages.sender_id` → `users.id`
- `messages.recipient_id` → `users.id`
- `office_rentals.doctor_id` → `doctors.id`
- `office_rentals.consultorio_id` → `consultorios.id`
- `overwritten_reservations.doctor_id` → `doctors.id`
- `overwritten_reservations.patient_id` → `patients.id`
- `patient_access_tokens.patient_id` → `patients.id`
- `patient_doctors.doctor_id` → `doctors.id`
- `patient_doctors.patient_id` → `patients.id`
- `patient_files.patient_id` → `patients.id`
- `patient_files.uploaded_by` → `users.id`
- `patient_medications.added_by` → `users.id`
- `patient_medications.patient_id` → `patients.id`
- `patient_medications.vademecum_id` → `vademecum.id`
- `patients.institution_id` → `institutions.id`
- `patients.insurance_id` → `insurances.id`
- `patients.user_id` → `users.id`
- `prescription_items.prescription_id` → `prescriptions.id`
- `prescription_items.vademecum_id` → `vademecum.id`
- `prescription_request_tokens.doctor_id` → `doctors.id`
- `prescription_request_tokens.patient_id` → `patients.id`
- `prescriptions.appointment_id` → `appointments.id`
- `price_adjustment_ledger.period` → `price_adjustment_periods.period`
- `price_variation_notices.appointment_id` → `appointments.id`
- `recently_freed_slots.doctor_id` → `doctors.id`
- `secretaries.user_id` → `users.id`
- `transactions.doctor_id` → `doctors.id`
- `transactions.institution_id` → `institutions.id`
- `transactions.rental_id` → `office_rentals.id`
- `transactions.appointment_id` → `appointments.id`
- `transactions.request_id` → `medical_requests.id`
- `transactions.related_user_id` → `users.id`
- `user_typing_status.user_id` → `users.id`
- `user_typing_status.target_id` → `users.id`
- `whatsapp_messages.patient_id` → `patients.id`
- `whatsapp_pending_bookings.doctor_id` → `doctors.id`
- `whatsapp_pending_bookings.patient_id` → `patients.id`

## Vistas

- `v_appointment_details`
- `v_medical_request_details`
- `view_daily_balances`
- `view_daily_cash_reconciliation`
- `view_daily_financial_summary`
- `view_doctor_financial_health`
- `view_patient_balances`
- `view_patients_extended`
- `view_recent_patients`


## Triggers

> Instalados en producción (`secretary-legacy-db`), verificado el 2026-12-07:
```sql
SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='clinical_management';
-- Resultado en producción: 4 filas
```

- `trg_audit_transaction_delete` - Registra borrados de transacciones
- `trg_audit_transaction_insert` - Registra inserciones
- `trg_audit_transaction_update` - Registra actualizaciones  
- `trg_office_rental_insert` - Sincroniza alquileres con transacciones

## Procedimientos

- `proc_apply_price_increase`
- `proc_pay_doctor_debt`
- `proc_pay_patient_debt`
- `sp_book_appointment`
- `sp_create_transaction`
- `sp_get_daily_schedule`
- `sp_get_free_slots`
- `sp_get_search_suggestions`
- `sp_mark_as_bonified`
- `sp_search_appointments`
- `sp_search_patients`
- `sp_sync_appointment_payment_status`
- `sp_sync_rental_payment_status`
- `sp_sync_request_payment_status`

## Funciones

- `fn_calculate_service_price`
- `fn_round_price`

## Señales para revisar

### Tablas sin referencias en el backend

- `deleted_appointments`
- `transaction_audits` (usada por triggers de auditoría)

### Tablas posiblemente muertas

- `deleted_appointments`: sin backend y sin uso en vistas/triggers.

### Tablas sin FK salientes

- `active_holidays`
- `clinic_knowledge_documents`
- `consultorios`
- `deleted_appointments`
- `google_sync_queue`
- `institutions`
- `insurances`
- `patient_statistics`
- `phone_numbers`
- `price_adjustment_periods`
- `price_changes`
- `price_closing_summaries`
- `recycle_bin`
- `system_settings`
- `transaction_audits`
- `users`
- `vademecum`

### Tablas más referenciadas por el backend

- `appointments`: 187
- `doctors`: 146
- `patients`: 139
- `transactions`: 97
- `users`: 94
- `institutions`: 59
- `price_changes`: 44
- `secretaries`: 36
- `medical_requests`: 33
- `messages`: 32
- `prescriptions`: 30
- `price_adjustment_ledger`: 19
- `insurances`: 15
- `patient_medications`: 15
- `whatsapp_pending_bookings`: 15

> **Nota**: Los conteos de referencias del backend pueden no coincidir exactamente con lo obtenido del análisis local (230 refs para appointments, 146 para doctors, etc.). Ejecutar el script `generate_inventory.py` contra la base real para actualizar.