-- Migration 46: los cálculos de Finanzas pasan a la base (caja, cierres, resumen y deudas).
-- Origen: diagnóstico de /finances (2026-12-07, db/analysis/finanzas-diagnostico.md). La pantalla
--         calculaba la caja con las últimas 1000 transacciones (doctora 10: efectivo real $290.000,
--         pantalla $70.000), mezclaba medios de pago y sumaba como deuda cobros de turnos cancelados
--         o ya cerrados como pagados. Pedido: "hacer más en la bbdd para asegurar cálculos y lógica".
-- Requiere: migraciones 41 (fn_appointment_payment_status) y 45 (pagos de turno / institución).
-- Rollback: 46_finance_cash_views_rollback.sql
--
-- NO modifica datos existentes: crea funciones, vistas y procedimientos. Los procedimientos solo
-- insertan cierres/entregas o anulan una transacción cuando la app los llama.
--
-- Convenciones:
--   - transactions.transaction_date está en hora local (Buenos Aires), igual que la API (nowLocalSQL).
--   - "Hoy" = fn_local_today() (UTC - 3, Argentina no tiene horario de verano).
--   - Medio de pago (canal de caja) = fn_payment_channel(method): cash, transfer, debit, credit,
--     mercadopago. 'bonified' y 'on_account' no son plata ('none'): no suman a la caja.
--   - Movimiento de caja: solo transacciones 'paid'. Ingreso (+), gasto (-), entrega/cierre (-).
--   - Entrega/cierre = is_withdrawal = 1 o type = 'withdrawal'.
--   - Estado 'void' (anulada, sp_void_transaction): no cuenta en caja ni en deudas.
--
-- Objetos:
--   Funciones : fn_local_now, fn_local_today, fn_payment_channel, fn_cash_delta, fn_debt_state
--   Vistas    : v_cash_movements, v_cash_daily, v_cash_box, v_cash_pending_closures,
--               v_finance_summary, v_debts, v_debt_summary
--   Proced.   : sp_close_cash_day (+ sp_close_cash_day_quiet), sp_close_pending_days,
--               sp_deliver_cash, sp_void_transaction
--   (ninguno abre ni cierra transacción: la API la maneja)

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- ---------------------------------------------------------------- funciones
DROP FUNCTION IF EXISTS `fn_local_now`;
DELIMITER //
CREATE FUNCTION `fn_local_now`() RETURNS DATETIME
    NOT DETERMINISTIC NO SQL
BEGIN
    RETURN UTC_TIMESTAMP() - INTERVAL 3 HOUR;
END //
DELIMITER ;

DROP FUNCTION IF EXISTS `fn_local_today`;
DELIMITER //
CREATE FUNCTION `fn_local_today`() RETURNS DATE
    NOT DETERMINISTIC NO SQL
BEGIN
    RETURN DATE(UTC_TIMESTAMP() - INTERVAL 3 HOUR);
END //
DELIMITER ;

-- Medio de pago normalizado. NULL = 'cash' (default de la columna). 'none' = no es plata.
DROP FUNCTION IF EXISTS `fn_payment_channel`;
DELIMITER //
CREATE FUNCTION `fn_payment_channel`(p_method VARCHAR(50)) RETURNS VARCHAR(20)
    DETERMINISTIC NO SQL
BEGIN
    DECLARE m VARCHAR(50) DEFAULT LOWER(TRIM(COALESCE(p_method, 'cash')));
    RETURN CASE
        WHEN m IN ('cash', 'efectivo', '') THEN 'cash'
        WHEN m IN ('transfer', 'transferencia') THEN 'transfer'
        WHEN m IN ('debit', 'debito', 'débito') THEN 'debit'
        WHEN m IN ('credit', 'credito', 'crédito') THEN 'credit'
        WHEN m IN ('mercadopago', 'mercado_pago', 'mp') THEN 'mercadopago'
        WHEN m IN ('bonified', 'on_account') THEN 'none'
        ELSE 'other'
    END;
END //
DELIMITER ;

-- Efecto de una transacción en la caja: + ingreso, - gasto, - entrega/cierre. 0 si no es plata.
DROP FUNCTION IF EXISTS `fn_cash_delta`;
DELIMITER //
CREATE FUNCTION `fn_cash_delta`(
    p_type VARCHAR(50), p_is_withdrawal TINYINT, p_status VARCHAR(50),
    p_amount DECIMAL(10,2), p_method VARCHAR(50)
) RETURNS DECIMAL(12,2)
    DETERMINISTIC NO SQL
BEGIN
    IF p_status <> 'paid' OR fn_payment_channel(p_method) = 'none' THEN RETURN 0; END IF;
    IF COALESCE(p_is_withdrawal, 0) = 1 OR p_type = 'withdrawal' THEN RETURN -p_amount; END IF;
    IF p_type LIKE 'income%' THEN RETURN p_amount; END IF;
    IF p_type LIKE 'expense%' THEN RETURN -p_amount; END IF;
    RETURN 0;
END //
DELIMITER ;

-- Estado de una deuda pendiente (transactions.status = 'pending'):
--   'owed'          : se debe de verdad (turno atendido o que confirmó y no vino, según la regla de
--                     la 41, sin estar cerrado como pagado; solicitud no pagada/bonificada; alquiler)
--   'scheduled'     : turno que todavía no pasó o no se atendió (pendiente/confirmado/reprogramado)
--   'not_applicable': turno cancelado/suspendido/ausente sin confirmar, o ya figura pagado/bonificado
--   'unlinked'      : cobro pendiente sin turno, solicitud ni alquiler (revisar a mano)
DROP FUNCTION IF EXISTS `fn_debt_state`;
DELIMITER //
CREATE FUNCTION `fn_debt_state`(
    p_appointment_id INT, p_request_id INT, p_rental_id INT
) RETURNS VARCHAR(20)
    READS SQL DATA
BEGIN
    DECLARE v_status VARCHAR(20);
    DECLARE v_confirmed DATETIME;
    DECLARE v_pay VARCHAR(10);
    DECLARE v_bonified TINYINT;
    DECLARE v_req_pay VARCHAR(20);
    DECLARE v_found INT DEFAULT 0;

    IF p_appointment_id IS NOT NULL THEN
        SELECT COUNT(*), MAX(status), MAX(confirmed_at), MAX(payment_status), MAX(COALESCE(bonified, 0))
          INTO v_found, v_status, v_confirmed, v_pay, v_bonified
          FROM appointments WHERE id = p_appointment_id;
        IF v_found = 0 THEN RETURN 'unlinked'; END IF;
        IF v_bonified = 1 THEN RETURN 'not_applicable'; END IF;
        IF v_status IN ('arrived', 'completed', 'attended') OR (v_status = 'absent' AND v_confirmed IS NOT NULL) THEN
            RETURN IF(fn_appointment_payment_status(p_appointment_id, v_status, v_confirmed, v_pay) IN ('debt', 'partial'),
                      'owed', 'not_applicable');
        END IF;
        IF v_status IN ('pending', 'confirmed', 'rescheduled', 'reserved') THEN RETURN 'scheduled'; END IF;
        RETURN 'not_applicable';
    END IF;
    IF p_request_id IS NOT NULL THEN
        SELECT COUNT(*), MAX(payment_status) INTO v_found, v_req_pay FROM medical_requests WHERE id = p_request_id;
        IF v_found = 0 THEN RETURN 'unlinked'; END IF;
        RETURN IF(v_req_pay IN ('paid', 'bonified'), 'not_applicable', 'owed');
    END IF;
    IF p_rental_id IS NOT NULL THEN RETURN 'owed'; END IF;
    RETURN 'unlinked';
END //
DELIMITER ;

-- ---------------------------------------------------------------- vistas de caja
-- Cada movimiento de plata (transacciones pagadas que no son bonificación ni "a cuenta").
CREATE OR REPLACE VIEW `v_cash_movements` AS
SELECT t.id,
       DATE(t.transaction_date) AS movement_date,
       t.transaction_date,
       t.doctor_id,
       fn_payment_channel(t.method) AS channel,
       CASE WHEN COALESCE(t.is_withdrawal, 0) = 1 OR t.type = 'withdrawal' THEN 'delivery'
            WHEN t.type LIKE 'income%' THEN 'income'
            WHEN t.type LIKE 'expense%' THEN 'expense'
            ELSE 'other' END AS kind,
       t.amount,
       fn_cash_delta(t.type, t.is_withdrawal, t.status, t.amount, t.method) AS delta,
       t.appointment_id, t.request_id, t.institution_id, t.related_user_id, t.description
  FROM transactions t
 WHERE t.status = 'paid'
   AND fn_payment_channel(t.method) <> 'none';

-- Por día, médico y medio: ingresos, gastos, entregas y lo que quedó sin entregar ese día.
CREATE OR REPLACE VIEW `v_cash_daily` AS
SELECT m.movement_date,
       m.doctor_id,
       m.channel,
       SUM(CASE WHEN m.kind = 'income' THEN m.amount ELSE 0 END) AS income,
       SUM(CASE WHEN m.kind = 'expense' THEN m.amount ELSE 0 END) AS expense,
       SUM(CASE WHEN m.kind = 'delivery' THEN m.amount ELSE 0 END) AS delivered,
       SUM(m.delta) AS remaining,
       SUM(m.kind = 'delivery') AS deliveries,
       MAX(CASE WHEN m.kind <> 'delivery' THEN m.transaction_date END) AS last_movement_at
  FROM v_cash_movements m
 GROUP BY m.movement_date, m.doctor_id, m.channel;

-- Caja actual por médico y medio, sobre TODO el histórico.
CREATE OR REPLACE VIEW `v_cash_box` AS
SELECT c.doctor_id,
       d.full_name AS doctor_name,
       c.channel,
       SUM(c.remaining) AS balance,
       SUM(CASE WHEN c.remaining > 0.01 THEN 1 ELSE 0 END) AS days_pending,
       MIN(CASE WHEN c.remaining > 0.01 THEN c.movement_date END) AS oldest_pending_day,
       MAX(CASE WHEN c.deliveries > 0 THEN c.movement_date END) AS last_delivery_day
  FROM v_cash_daily c
  LEFT JOIN doctors d ON d.id = c.doctor_id
 GROUP BY c.doctor_id, d.full_name, c.channel;

-- Días con plata sin entregar (reemplaza el cálculo del navegador). Hoy incluido (is_today = 1).
CREATE OR REPLACE VIEW `v_cash_pending_closures` AS
SELECT c.movement_date,
       c.doctor_id,
       d.full_name AS doctor_name,
       c.channel,
       c.income, c.expense, c.delivered,
       c.remaining AS to_deliver,
       c.last_movement_at,
       (c.movement_date = fn_local_today()) AS is_today
  FROM v_cash_daily c
  LEFT JOIN doctors d ON d.id = c.doctor_id
 WHERE c.remaining > 0.01;

-- Resumen hoy / mes / año por médico y medio (reemplaza las ~18 consultas de /finances/stats).
CREATE OR REPLACE VIEW `v_finance_summary` AS
SELECT c.doctor_id,
       c.channel,
       SUM(CASE WHEN c.movement_date = fn_local_today() THEN c.income ELSE 0 END) AS income_today,
       SUM(CASE WHEN c.movement_date = fn_local_today() THEN c.expense ELSE 0 END) AS expense_today,
       SUM(CASE WHEN c.movement_date = fn_local_today() THEN c.delivered ELSE 0 END) AS delivered_today,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-%m-01') AND c.movement_date <= fn_local_today() THEN c.income ELSE 0 END) AS income_month,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-%m-01') AND c.movement_date <= fn_local_today() THEN c.expense ELSE 0 END) AS expense_month,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-%m-01') AND c.movement_date <= fn_local_today() THEN c.delivered ELSE 0 END) AS delivered_month,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-01-01') AND c.movement_date <= fn_local_today() THEN c.income ELSE 0 END) AS income_year,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-01-01') AND c.movement_date <= fn_local_today() THEN c.expense ELSE 0 END) AS expense_year,
       SUM(CASE WHEN c.movement_date >= DATE_FORMAT(fn_local_today(), '%Y-01-01') AND c.movement_date <= fn_local_today() THEN c.delivered ELSE 0 END) AS delivered_year,
       SUM(c.remaining) AS balance
  FROM v_cash_daily c
 GROUP BY c.doctor_id, c.channel;

-- ---------------------------------------------------------------- vistas de deudas
-- Cada cobro pendiente con su origen y si es deuda de verdad (fn_debt_state).
CREATE OR REPLACE VIEW `v_debts` AS
SELECT t.id AS transaction_id,
       t.amount,
       t.transaction_date,
       t.doctor_id,
       CASE WHEN t.appointment_id IS NOT NULL AND t.institution_id IS NOT NULL THEN 'appointment_institution'
            WHEN t.appointment_id IS NOT NULL THEN 'appointment_patient'
            WHEN t.request_id IS NOT NULL THEN 'request'
            WHEN t.rental_id IS NOT NULL THEN 'rental'
            WHEN t.institution_id IS NOT NULL THEN 'institution'
            ELSE 'unlinked' END AS origin,
       fn_debt_state(t.appointment_id, t.request_id, t.rental_id) AS debt_state,
       t.appointment_id, t.request_id, t.rental_id, t.institution_id, t.related_user_id,
       p.id AS patient_id, p.full_name AS patient_name,
       a.appointment_date, a.status AS appointment_status,
       t.description
  FROM transactions t
  LEFT JOIN appointments a ON a.id = t.appointment_id
  LEFT JOIN patients p ON p.id = COALESCE(a.patient_id,
                                         (SELECT p2.id FROM patients p2 WHERE p2.user_id = t.related_user_id LIMIT 1))
 WHERE t.status = 'pending'
   AND COALESCE(t.is_withdrawal, 0) = 0;

-- Totales por médico, origen y estado de la deuda. "Deuda real" = debt_state 'owed'.
CREATE OR REPLACE VIEW `v_debt_summary` AS
SELECT doctor_id, origin, debt_state, COUNT(*) AS items, SUM(amount) AS amount
  FROM v_debts
 GROUP BY doctor_id, origin, debt_state;

-- ---------------------------------------------------------------- procedimientos
-- Cierra lo que quedó sin entregar de un día, médico y medio: registra una entrega por ese monto,
-- con fecha del mismo día (un minuto después del último movimiento). Rechaza si no queda nada.
DROP PROCEDURE IF EXISTS `sp_close_cash_day`;
DELIMITER //
CREATE PROCEDURE `sp_close_cash_day`(
    IN p_doctor_id INT,
    IN p_day DATE,
    IN p_channel VARCHAR(20),
    IN p_user_label VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_remaining DECIMAL(12,2) DEFAULT 0;

    IF p_doctor_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Falta el médico de la caja.';
    END IF;
    IF p_day IS NULL OR p_day > fn_local_today() THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La fecha del cierre no es válida.';
    END IF;
    IF p_channel IS NULL OR p_channel IN ('none', 'other') OR fn_payment_channel(p_channel) <> p_channel THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El medio de pago del cierre no es válido.';
    END IF;

    IF (SELECT COUNT(*) FROM doctors WHERE id = p_doctor_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El médico no existe.';
    END IF;

    -- Un cierre por vez por médico (bloquea la fila del médico hasta el fin de la transacción).
    CALL sp_close_cash_day_quiet(p_doctor_id, p_day, p_channel, p_user_label, v_remaining);
    IF v_remaining <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ese día ya está cerrado para ese medio de pago.';
    END IF;

    SELECT LAST_INSERT_ID() AS transaction_id, v_remaining AS amount, p_day AS day, p_channel AS channel;
END //
DELIMITER ;

-- Cierra todos los días pendientes hasta p_until (incluido) de un médico (o de todos si es NULL).
-- Devuelve cuántos cierres hizo y el total entregado.
DROP PROCEDURE IF EXISTS `sp_close_pending_days`;
DELIMITER //
CREATE PROCEDURE `sp_close_pending_days`(
    IN p_doctor_id INT,
    IN p_until DATE,
    IN p_user_label VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE done INT DEFAULT FALSE;
    DECLARE v_day DATE;
    DECLARE v_doc INT;
    DECLARE v_channel VARCHAR(20);
    DECLARE v_amount DECIMAL(12,2);
    DECLARE v_count INT DEFAULT 0;
    DECLARE v_total DECIMAL(14,2) DEFAULT 0;
    DECLARE v_until DATE DEFAULT LEAST(COALESCE(p_until, fn_local_today()), fn_local_today());

    -- Se arma la lista antes de insertar (los cierres cambian la vista que se recorre).
    DECLARE cur CURSOR FOR
        SELECT movement_date, doctor_id, channel, to_deliver
          FROM tmp_close_days ORDER BY movement_date, doctor_id, channel;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    DROP TEMPORARY TABLE IF EXISTS tmp_close_days;
    CREATE TEMPORARY TABLE tmp_close_days AS
        SELECT movement_date, doctor_id, channel, to_deliver
          FROM v_cash_pending_closures
         WHERE movement_date <= v_until
           AND doctor_id IS NOT NULL
           AND channel NOT IN ('none', 'other')
           AND (p_doctor_id IS NULL OR doctor_id = p_doctor_id);

    OPEN cur;
    read_loop: LOOP
        FETCH cur INTO v_day, v_doc, v_channel, v_amount;
        IF done THEN LEAVE read_loop; END IF;
        CALL sp_close_cash_day_quiet(v_doc, v_day, v_channel, p_user_label, v_amount);
        IF v_amount > 0 THEN
            SET v_count = v_count + 1;
            SET v_total = v_total + v_amount;
        END IF;
    END LOOP;
    CLOSE cur;
    DROP TEMPORARY TABLE IF EXISTS tmp_close_days;

    SELECT v_count AS closures, v_total AS total;
END //
DELIMITER ;

-- Igual que sp_close_cash_day pero sin devolver filas (para llamarlo en un bucle) y sin error si
-- el día ya quedó cerrado: devuelve en p_amount lo cerrado (0 si no había nada).
DROP PROCEDURE IF EXISTS `sp_close_cash_day_quiet`;
DELIMITER //
CREATE PROCEDURE `sp_close_cash_day_quiet`(
    IN p_doctor_id INT,
    IN p_day DATE,
    IN p_channel VARCHAR(20),
    IN p_user_label VARCHAR(100),
    OUT p_amount DECIMAL(12,2)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_remaining DECIMAL(12,2) DEFAULT 0;
    DECLARE v_last DATETIME;
    DECLARE v_lock INT;
    DECLARE v_label VARCHAR(40);

    SET p_amount = 0;
    SELECT id INTO v_lock FROM doctors WHERE id = p_doctor_id FOR UPDATE;
    IF v_lock IS NOT NULL AND p_day <= fn_local_today() THEN
        SELECT COALESCE(SUM(remaining), 0), MAX(last_movement_at) INTO v_remaining, v_last
          FROM v_cash_daily
         WHERE doctor_id = p_doctor_id AND movement_date = p_day AND channel = p_channel;
        IF v_remaining > 0.01 THEN
            SET v_label = CASE p_channel WHEN 'cash' THEN 'Efectivo' WHEN 'transfer' THEN 'Transferencia'
                                         WHEN 'debit' THEN 'Débito' WHEN 'credit' THEN 'Crédito'
                                         WHEN 'mercadopago' THEN 'MercadoPago' ELSE p_channel END;
            INSERT INTO transactions (type, amount, description, transaction_date, doctor_id, method, status, is_withdrawal)
            VALUES ('withdrawal', v_remaining,
                    LEFT(CONCAT('Cierre de caja (', DATE_FORMAT(p_day, '%Y-%m-%d'), ') - ', v_label,
                                IF(COALESCE(TRIM(p_user_label), '') = '', '', CONCAT(' - ', TRIM(p_user_label)))), 255),
                    LEAST(COALESCE(v_last, TIMESTAMP(p_day, '20:00:00')) + INTERVAL 1 MINUTE, TIMESTAMP(p_day, '23:59:59')),
                    p_doctor_id, p_channel, 'paid', 1);
            SET p_amount = v_remaining;
        END IF;
    END IF;
END //
DELIMITER ;

-- Entrega manual de caja ("Entregar a ..."): monto elegido, con fecha y hora de ahora.
-- No puede superar lo que hay en la caja de ese médico y medio (v_cash_box).
DROP PROCEDURE IF EXISTS `sp_deliver_cash`;
DELIMITER //
CREATE PROCEDURE `sp_deliver_cash`(
    IN p_doctor_id INT,
    IN p_channel VARCHAR(20),
    IN p_amount DECIMAL(10,2),
    IN p_description VARCHAR(200)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_balance DECIMAL(12,2) DEFAULT 0;
    DECLARE v_lock INT;
    DECLARE v_msg VARCHAR(255);

    IF p_amount IS NULL OR p_amount <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El monto a entregar tiene que ser mayor a cero.';
    END IF;
    IF p_channel IS NULL OR p_channel IN ('none', 'other') OR fn_payment_channel(p_channel) <> p_channel THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El medio de pago de la entrega no es válido.';
    END IF;
    SELECT id INTO v_lock FROM doctors WHERE id = p_doctor_id FOR UPDATE;
    IF v_lock IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El médico no existe.';
    END IF;

    SELECT COALESCE(SUM(balance), 0) INTO v_balance
      FROM v_cash_box WHERE doctor_id = p_doctor_id AND channel = p_channel;
    IF p_amount > v_balance + 0.01 THEN
        SET v_msg = CONCAT('El monto ($', FORMAT(p_amount, 2, 'es_AR'), ') supera lo que hay en la caja ($',
                           FORMAT(v_balance, 2, 'es_AR'), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    INSERT INTO transactions (type, amount, description, transaction_date, doctor_id, method, status, is_withdrawal)
    VALUES ('withdrawal', p_amount, LEFT(COALESCE(NULLIF(TRIM(p_description), ''), 'Entrega de caja'), 255),
            fn_local_now(), p_doctor_id, p_channel, 'paid', 1);

    SELECT LAST_INSERT_ID() AS transaction_id, p_amount AS amount, v_balance - p_amount AS balance_after;
END //
DELIMITER ;

-- Anula una transacción en vez de borrarla: queda en la historia con estado 'void' y el motivo,
-- y deja de contar en caja y deudas. Recalcula el estado de pago del turno/solicitud/alquiler.
DROP PROCEDURE IF EXISTS `sp_void_transaction`;
DELIMITER //
CREATE PROCEDURE `sp_void_transaction`(
    IN p_transaction_id INT,
    IN p_reason VARCHAR(150),
    IN p_user_label VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_status VARCHAR(50);
    DECLARE v_appt INT;
    DECLARE v_req INT;
    DECLARE v_rental INT;
    DECLARE v_found INT DEFAULT 0;

    IF COALESCE(TRIM(p_reason), '') = '' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Indicá el motivo de la anulación.';
    END IF;
    SELECT COUNT(*), MAX(status), MAX(appointment_id), MAX(request_id), MAX(rental_id)
      INTO v_found, v_status, v_appt, v_req, v_rental
      FROM transactions WHERE id = p_transaction_id FOR UPDATE;
    IF v_found = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción no existe.';
    END IF;
    IF v_status = 'void' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La transacción ya está anulada.';
    END IF;

    UPDATE transactions
       SET status = 'void',
           description = LEFT(CONCAT(COALESCE(description, ''), ' [ANULADA ',
                                     DATE_FORMAT(fn_local_now(), '%d/%m/%Y'),
                                     IF(COALESCE(TRIM(p_user_label), '') = '', '', CONCAT(' por ', TRIM(p_user_label))),
                                     ': ', TRIM(p_reason), ']'), 255)
     WHERE id = p_transaction_id;

    IF v_appt IS NOT NULL THEN CALL sp_sync_appointment_payment_status(v_appt); END IF;
    IF v_req IS NOT NULL THEN CALL sp_sync_request_payment_status(v_req); END IF;
    IF v_rental IS NOT NULL THEN CALL sp_sync_rental_payment_status(v_rental); END IF;

    SELECT p_transaction_id AS transaction_id, v_status AS previous_status;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
