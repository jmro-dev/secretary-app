SELECT 'TABLA' AS objeto, 'FILAS' AS detalle UNION ALL
SELECT 'active_holidays', COUNT(*) FROM `active_holidays`
UNION ALL
SELECT 'appointments', COUNT(*) FROM `appointments`
UNION ALL
SELECT 'audit_logs', COUNT(*) FROM `audit_logs`
UNION ALL
SELECT 'cash_box_balancings', COUNT(*) FROM `cash_box_balancings`
UNION ALL
SELECT 'clinic_knowledge_documents', COUNT(*) FROM `clinic_knowledge_documents`
UNION ALL
SELECT 'consultorios', COUNT(*) FROM `consultorios`
UNION ALL
SELECT 'deleted_appointments', COUNT(*) FROM `deleted_appointments`
UNION ALL
SELECT 'doctors', COUNT(*) FROM `doctors`
UNION ALL
SELECT 'doctor_integrations', COUNT(*) FROM `doctor_integrations`
UNION ALL
SELECT 'doctor_schedules', COUNT(*) FROM `doctor_schedules`
UNION ALL
SELECT 'google_sync_queue', COUNT(*) FROM `google_sync_queue`
UNION ALL
SELECT 'institutions', COUNT(*) FROM `institutions`
UNION ALL
SELECT 'insurances', COUNT(*) FROM `insurances`
UNION ALL
SELECT 'invoices', COUNT(*) FROM `invoices`
UNION ALL
SELECT 'medical_licenses', COUNT(*) FROM `medical_licenses`
UNION ALL
SELECT 'medical_requests', COUNT(*) FROM `medical_requests`
UNION ALL
SELECT 'medical_request_items', COUNT(*) FROM `medical_request_items`
UNION ALL
SELECT 'messages', COUNT(*) FROM `messages`
UNION ALL
SELECT 'office_rentals', COUNT(*) FROM `office_rentals`
UNION ALL
SELECT 'overwritten_reservations', COUNT(*) FROM `overwritten_reservations`
UNION ALL
SELECT 'patients', COUNT(*) FROM `patients`
UNION ALL
SELECT 'patient_access_tokens', COUNT(*) FROM `patient_access_tokens`
UNION ALL
SELECT 'patient_doctors', COUNT(*) FROM `patient_doctors`
UNION ALL
SELECT 'patient_files', COUNT(*) FROM `patient_files`
UNION ALL
SELECT 'patient_medications', COUNT(*) FROM `patient_medications`
UNION ALL
SELECT 'patient_statistics', COUNT(*) FROM `patient_statistics`
UNION ALL
SELECT 'phone_numbers', COUNT(*) FROM `phone_numbers`
UNION ALL
SELECT 'prescriptions', COUNT(*) FROM `prescriptions`
UNION ALL
SELECT 'prescription_items', COUNT(*) FROM `prescription_items`
UNION ALL
SELECT 'prescription_request_tokens', COUNT(*) FROM `prescription_request_tokens`
UNION ALL
SELECT 'price_adjustment_ledger', COUNT(*) FROM `price_adjustment_ledger`
UNION ALL
SELECT 'price_adjustment_periods', COUNT(*) FROM `price_adjustment_periods`
UNION ALL
SELECT 'price_changes', COUNT(*) FROM `price_changes`
UNION ALL
SELECT 'price_closing_summaries', COUNT(*) FROM `price_closing_summaries`
UNION ALL
SELECT 'price_variation_notices', COUNT(*) FROM `price_variation_notices`
UNION ALL
SELECT 'recently_freed_slots', COUNT(*) FROM `recently_freed_slots`
UNION ALL
SELECT 'recycle_bin', COUNT(*) FROM `recycle_bin`
UNION ALL
SELECT 'secretaries', COUNT(*) FROM `secretaries`
UNION ALL
SELECT 'system_settings', COUNT(*) FROM `system_settings`
UNION ALL
SELECT 'transactions', COUNT(*) FROM `transactions`
UNION ALL
SELECT 'transaction_audits', COUNT(*) FROM `transaction_audits`
UNION ALL
SELECT 'users', COUNT(*) FROM `users`
UNION ALL
SELECT 'user_typing_status', COUNT(*) FROM `user_typing_status`
UNION ALL
SELECT 'vademecum', COUNT(*) FROM `vademecum`
UNION ALL
SELECT 'whatsapp_messages', COUNT(*) FROM `whatsapp_messages`
UNION ALL
SELECT 'whatsapp_pending_bookings', COUNT(*) FROM `whatsapp_pending_bookings`
