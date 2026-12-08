-- Migration 47: las entregas de caja cubren primero lo más viejo.
-- Origen: al aplicar la 46 (2026-12-07), v_cash_pending_closures calculaba cada día por separado y
--         listaba 26 días desde enero que sumaban más que la caja (efectivo $810.000 contra $290.000):
--         históricamente las entregas no siempre se registraron el mismo día que los cobros (una
--         entrega cubría varios días o caía al día siguiente).
-- Requiere: migración 46.
-- Rollback: 47_finance_cash_fifo_rollback.sql
--
-- Regla: por médico y medio de pago se suma TODO lo entregado y se descuenta de lo cobrado (neto de
-- gastos) en orden de fecha. Lo que queda sin cubrir son los últimos días, y su suma es la caja.
-- "Cerrar" pasa a ser "entregar hasta tal día": un movimiento por medio de pago que cubre ese día y
-- todos los anteriores. No se puede dejar un día viejo sin entregar y cerrar uno posterior.
--
-- Cambios:
--   v_cash_pending_closures : días con plata sin entregar según la regla (to_deliver por día).
--   v_cash_box              : días pendientes y día más viejo según la regla (la caja no cambia).
--   sp_close_cash_until(médico | NULL = todos, hasta, medio | NULL = todos, usuario): reemplaza a
--       sp_close_cash_day, sp_close_cash_day_quiet y sp_close_pending_days (se borran: la app no los usa).
--   sp_deliver_cash (entrega manual por monto) sigue igual.
-- NO modifica datos. Sin transacción propia en el procedimiento (la API la maneja).

SET @saved_sql_mode = @@sql_mode;
SET sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION';

-- Días con plata sin entregar.
--   net     = cobrado - gastos del día (las entregas van aparte).
--   owed    = lo que quedaría sin entregar al final de ese día si todas las entregas (de cualquier
--             fecha) se hubieran aplicado a lo más viejo: acumulado de net - total entregado.
--   kept    = lo de ese día o anterior que sigue sin entregar hoy = max(0, mínimo de owed desde ese
--             día en adelante): un gasto posterior también se paga con lo más viejo que quedó.
--   to_deliver del día = kept del día - kept del día anterior. La suma por médico y medio es la caja.
CREATE OR REPLACE VIEW `v_cash_pending_closures` AS
WITH totals AS (
    SELECT doctor_id, channel, SUM(delivered) AS delivered_total
      FROM v_cash_daily
     GROUP BY doctor_id, channel
),
owed AS (
    SELECT d.movement_date, d.doctor_id, d.channel, d.income, d.expense, d.delivered, d.last_movement_at,
           SUM(d.income - d.expense) OVER (PARTITION BY d.doctor_id, d.channel ORDER BY d.movement_date
                                           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
             - t.delivered_total AS owed
      FROM v_cash_daily d
      JOIN totals t ON t.doctor_id <=> d.doctor_id AND t.channel = d.channel
),
kept AS (
    SELECT o.*,
           GREATEST(0, MIN(o.owed) OVER (PARTITION BY o.doctor_id, o.channel ORDER BY o.movement_date
                                         ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING)) AS kept
      FROM owed o
),
pending AS (
    SELECT k.*,
           k.kept - COALESCE(LAG(k.kept) OVER (PARTITION BY k.doctor_id, k.channel ORDER BY k.movement_date), 0)
             AS to_deliver
      FROM kept k
)
SELECT p.movement_date,
       p.doctor_id,
       doc.full_name AS doctor_name,
       p.channel,
       p.income, p.expense, p.delivered,
       p.to_deliver,
       p.last_movement_at,
       (p.movement_date = fn_local_today()) AS is_today
  FROM pending p
  LEFT JOIN doctors doc ON doc.id = p.doctor_id
 WHERE p.to_deliver > 0.01;

-- Caja actual por médico y medio (la caja es la misma de la 46; cambian los días pendientes).
CREATE OR REPLACE VIEW `v_cash_box` AS
SELECT b.doctor_id,
       d.full_name AS doctor_name,
       b.channel,
       b.balance,
       COALESCE(p.days_pending, 0) AS days_pending,
       p.oldest_pending_day,
       b.last_delivery_day
  FROM (SELECT doctor_id, channel, SUM(remaining) AS balance,
               MAX(CASE WHEN deliveries > 0 THEN movement_date END) AS last_delivery_day
          FROM v_cash_daily GROUP BY doctor_id, channel) b
  LEFT JOIN (SELECT doctor_id, channel, COUNT(*) AS days_pending, MIN(movement_date) AS oldest_pending_day
               FROM v_cash_pending_closures GROUP BY doctor_id, channel) p
         ON p.doctor_id <=> b.doctor_id AND p.channel = b.channel
  LEFT JOIN doctors d ON d.id = b.doctor_id;

DROP PROCEDURE IF EXISTS `sp_close_pending_days`;
DROP PROCEDURE IF EXISTS `sp_close_cash_day`;
DROP PROCEDURE IF EXISTS `sp_close_cash_day_quiet`;

-- Entrega todo lo pendiente hasta p_until (incluido): un movimiento por médico y medio de pago.
-- Fecha del movimiento: si p_until es hoy, ahora; si no, un minuto después del último cobro de ese
-- día (el cierre queda en el día que cierra). Devuelve una fila por entrega registrada.
DROP PROCEDURE IF EXISTS `sp_close_cash_until`;
DELIMITER //
CREATE PROCEDURE `sp_close_cash_until`(
    IN p_doctor_id INT,
    IN p_until DATE,
    IN p_channel VARCHAR(20),
    IN p_user_label VARCHAR(100)
)
    MODIFIES SQL DATA
BEGIN
    DECLARE v_until DATE DEFAULT COALESCE(p_until, fn_local_today());
    DECLARE v_count INT DEFAULT 0;

    IF v_until > fn_local_today() THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No se puede cerrar la caja de un día que todavía no llegó.';
    END IF;
    IF p_channel IS NOT NULL AND (p_channel IN ('none', 'other') OR fn_payment_channel(p_channel) <> p_channel) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El medio de pago del cierre no es válido.';
    END IF;
    IF p_doctor_id IS NOT NULL AND (SELECT COUNT(*) FROM doctors WHERE id = p_doctor_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El médico no existe.';
    END IF;

    -- Un cierre por vez: bloquea las filas de los médicos involucrados hasta el fin de la transacción.
    SELECT COUNT(*) INTO v_count FROM (
        SELECT id FROM doctors WHERE p_doctor_id IS NULL OR id = p_doctor_id FOR UPDATE
    ) locked;

    DROP TEMPORARY TABLE IF EXISTS tmp_cash_close;
    CREATE TEMPORARY TABLE tmp_cash_close AS
        SELECT doctor_id, channel,
               SUM(to_deliver) AS amount,
               MIN(movement_date) AS from_day,
               MAX(CASE WHEN movement_date = v_until THEN last_movement_at END) AS last_at_until
          FROM v_cash_pending_closures
         WHERE movement_date <= v_until
           AND doctor_id IS NOT NULL
           AND channel NOT IN ('none', 'other')
           AND (p_doctor_id IS NULL OR doctor_id = p_doctor_id)
           AND (p_channel IS NULL OR channel = p_channel)
         GROUP BY doctor_id, channel
        HAVING SUM(to_deliver) > 0.01;

    IF (SELECT COUNT(*) FROM tmp_cash_close) = 0 THEN
        DROP TEMPORARY TABLE IF EXISTS tmp_cash_close;
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No hay nada pendiente de entregar hasta ese día.';
    END IF;

    INSERT INTO transactions (type, amount, description, transaction_date, doctor_id, method, status, is_withdrawal)
    SELECT 'withdrawal', c.amount,
           LEFT(CONCAT('Cierre de caja (', DATE_FORMAT(v_until, '%Y-%m-%d'), ')',
                       IF(c.from_day < v_until, CONCAT(' desde ', DATE_FORMAT(c.from_day, '%d/%m/%Y')), ''),
                       ' - ', CASE c.channel WHEN 'cash' THEN 'Efectivo' WHEN 'transfer' THEN 'Transferencia'
                                             WHEN 'debit' THEN 'Débito' WHEN 'credit' THEN 'Crédito'
                                             WHEN 'mercadopago' THEN 'MercadoPago' ELSE c.channel END,
                       IF(COALESCE(TRIM(p_user_label), '') = '', '', CONCAT(' - ', TRIM(p_user_label)))), 255),
           IF(v_until = fn_local_today(), fn_local_now(),
              LEAST(COALESCE(c.last_at_until, TIMESTAMP(v_until, '20:00:00')) + INTERVAL 1 MINUTE,
                    TIMESTAMP(v_until, '23:59:59'))),
           c.doctor_id, c.channel, 'paid', 1
      FROM tmp_cash_close c
     ORDER BY c.doctor_id, c.channel;

    SELECT doctor_id, channel, amount, from_day, v_until AS until_day FROM tmp_cash_close ORDER BY doctor_id, channel;
    DROP TEMPORARY TABLE IF EXISTS tmp_cash_close;
END //
DELIMITER ;

SET sql_mode = @saved_sql_mode;
