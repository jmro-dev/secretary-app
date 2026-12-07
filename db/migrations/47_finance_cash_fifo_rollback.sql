-- Rollback de la migración 47: vuelve a las vistas y procedimientos de caja de la 46.
-- Borra sp_close_cash_until y recrea v_cash_box, v_cash_pending_closures (cálculo por día),
-- sp_close_cash_day, sp_close_pending_days y sp_close_cash_day_quiet tal como estaban en la 46.
-- NO modifica datos: los cierres registrados con sp_close_cash_until quedan como transacciones.

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

DROP PROCEDURE IF EXISTS `sp_close_cash_until`;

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

SET sql_mode = @saved_sql_mode;
