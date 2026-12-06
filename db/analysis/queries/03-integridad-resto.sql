SELECT 'messages->users(sender)' AS chequeo, COUNT(*) AS filas FROM messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.sender_id IS NOT NULL AND u.id IS NULL;
SELECT 'messages->users(recipient)' AS chequeo, COUNT(*) AS filas FROM messages m LEFT JOIN users u ON u.id=m.recipient_id WHERE m.recipient_id IS NOT NULL AND u.id IS NULL;
SELECT 'whatsapp_messages->patients' AS chequeo, COUNT(*) AS filas FROM whatsapp_messages wm LEFT JOIN patients p ON p.id=wm.patient_id WHERE wm.patient_id IS NOT NULL AND p.id IS NULL;
SELECT 'recycle_bin->users' AS chequeo, COUNT(*) AS filas FROM recycle_bin rb LEFT JOIN users u ON u.id=rb.deleted_by_id WHERE rb.deleted_by_id IS NOT NULL AND u.id IS NULL;
SELECT 'phone_numbers->patients' AS chequeo, COUNT(*) AS filas FROM phone_numbers pn LEFT JOIN patients p ON p.id=pn.entity_id WHERE pn.entity_type='patient' AND p.id IS NULL;
SELECT 'recently_freed_slots->doctors' AS chequeo, COUNT(*) AS filas FROM recently_freed_slots rs LEFT JOIN doctors d ON d.id=rs.doctor_id WHERE d.id IS NULL;
SELECT 'deleted_appointments->patients' AS chequeo, COUNT(*) AS filas FROM deleted_appointments a LEFT JOIN patients p ON p.id=a.patient_id WHERE p.id IS NULL;

SELECT 'patients dni vacio/null' AS chequeo, COUNT(*) AS filas FROM patients WHERE dni IS NULL OR TRIM(dni)='';
SELECT 'patients dni duplicado (grupos)' AS chequeo, COUNT(*) AS filas FROM (SELECT dni FROM patients WHERE dni IS NOT NULL AND TRIM(dni)<>'' GROUP BY dni HAVING COUNT(*)>1) x;
SELECT 'patients telefono vacio/null' AS chequeo, COUNT(*) AS filas FROM patients WHERE phone IS NULL OR TRIM(phone)='';
SELECT 'patients full_name vacio/null' AS chequeo, COUNT(*) AS filas FROM patients WHERE full_name IS NULL OR TRIM(full_name)='';
SELECT 'patients sin user_id' AS chequeo, COUNT(*) AS filas FROM patients WHERE user_id IS NULL;
SELECT 'users username duplicado' AS chequeo, COUNT(*) AS filas FROM (SELECT username FROM users GROUP BY username HAVING COUNT(*)>1) x;
SELECT 'doctors dni duplicado' AS chequeo, COUNT(*) AS filas FROM (SELECT dni FROM doctors WHERE dni IS NOT NULL AND TRIM(dni)<>'' GROUP BY dni HAVING COUNT(*)>1) x;
SELECT 'transactions amount <= 0' AS chequeo, COUNT(*) AS filas FROM transactions WHERE amount <= 0;
SELECT 'transactions sin appointment/request/rental' AS chequeo, COUNT(*) AS filas FROM transactions WHERE appointment_id IS NULL AND request_id IS NULL AND rental_id IS NULL;
SELECT 'recycle_bin expirado' AS chequeo, COUNT(*) AS filas FROM recycle_bin WHERE expires_at IS NOT NULL AND expires_at < NOW();
SELECT 'tokens paciente expirados' AS chequeo, COUNT(*) AS filas FROM patient_access_tokens WHERE expires_at IS NOT NULL AND expires_at < NOW();
SELECT 'tokens receta sin usar y expirados' AS chequeo, COUNT(*) AS filas FROM prescription_request_tokens WHERE used=0 AND expires_at IS NOT NULL AND expires_at < NOW();
SELECT 'appointments consultorio_id no nulo' AS chequeo, COUNT(*) AS filas FROM appointments WHERE consultorio_id IS NOT NULL;
SELECT 'appointments slot duplicado (doctor+fecha)' AS chequeo, COUNT(*) AS filas FROM (SELECT doctor_id, appointment_date FROM appointments GROUP BY doctor_id, appointment_date HAVING COUNT(*)>1) x;
SELECT 'phone_numbers duplicado por entidad' AS chequeo, COUNT(*) AS filas FROM (SELECT entity_type, entity_id, phone_number FROM phone_numbers GROUP BY entity_type, entity_id, phone_number HAVING COUNT(*)>1) x;

SELECT 'appointments.status' AS grupo, status AS valor, COUNT(*) AS filas FROM appointments GROUP BY status ORDER BY filas DESC;
SELECT 'appointments.payment_status' AS grupo, payment_status AS valor, COUNT(*) AS filas FROM appointments GROUP BY payment_status ORDER BY filas DESC;
SELECT 'transactions.type' AS grupo, type AS valor, COUNT(*) AS filas FROM transactions GROUP BY type ORDER BY filas DESC;
SELECT 'transactions.status' AS grupo, status AS valor, COUNT(*) AS filas FROM transactions GROUP BY status ORDER BY filas DESC;
SELECT 'transactions.method' AS grupo, method AS valor, COUNT(*) AS filas FROM transactions GROUP BY method ORDER BY filas DESC;
SELECT 'transactions.is_withdrawal' AS grupo, is_withdrawal AS valor, COUNT(*) AS filas FROM transactions GROUP BY is_withdrawal;
SELECT 'requests.type' AS grupo, type AS valor, COUNT(*) AS filas FROM medical_requests GROUP BY type ORDER BY filas DESC;
SELECT 'requests.status' AS grupo, status AS valor, COUNT(*) AS filas FROM medical_requests GROUP BY status ORDER BY filas DESC;
SELECT 'users.role' AS grupo, role AS valor, COUNT(*) AS filas FROM users GROUP BY role ORDER BY filas DESC;
SELECT 'phone_numbers.entity_type' AS grupo, entity_type AS valor, COUNT(*) AS filas FROM phone_numbers GROUP BY entity_type ORDER BY filas DESC;
SELECT 'google_sync_queue.status' AS grupo, status AS valor, COUNT(*) AS filas FROM google_sync_queue GROUP BY status ORDER BY filas DESC;

SELECT 'transactions suma por estado' AS grupo, status AS valor, COUNT(*) AS filas, SUM(amount) AS total FROM transactions GROUP BY status;
SELECT 'transactions por metodo' AS grupo, method AS valor, COUNT(*) AS filas, SUM(amount) AS total FROM transactions GROUP BY method ORDER BY total DESC;
SELECT 'requests deuda' AS grupo, payment_status AS valor, COUNT(*) AS filas, SUM(debt_amount) AS total FROM medical_requests GROUP BY payment_status;
