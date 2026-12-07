# Finanzas (`/finances`): diagnóstico y propuesta — 2026-12-07

Revisión del código desplegado (`release-v1.0-cima` @ 98030edf) y de la base. Los números de producción
salen de `Claude outputs/diagnostico_finanzas.sh` (solo lectura); se completan cuando se corra.

Regla de trabajo (pedido 2026-12-07): **los cálculos y la lógica de plata van en la base**
(vistas, funciones, procedimientos, restricciones). La API solo llama y la pantalla solo muestra.

## 1. Qué está mal hoy

### Pantalla (front)
| # | Problema | Efecto |
|---|---|---|
| F1 | Trae **todas** las transacciones (`GET /finances/transactions`, la API corta en 1000) y calcula en el navegador la caja por médico, los cierres pendientes y los duplicados. | La "caja actual" y el botón "Entregar a …" salen de las últimas 1000 filas: con historia más larga el saldo es incorrecto. Lento. |
| F2 | **"Corregir duplicados" borra TODOS los cierres duplicados** de cada día (también el que había que dejar). | Pérdida de datos: el día queda sin cierre y vuelve a aparecer como pendiente. **No usar hasta arreglarlo.** |
| F3 | "Cerrar todo" / cierre automático: un `POST` por día y medio, sin transacción. Si falla a la mitad queda a medias. | Cierres parciales. |
| F4 | El día de un cierre se saca de un texto `(YYYY-MM-DD)` dentro de la descripción y se reconoce un cierre porque la descripción dice "Cierre". | Frágil: cambiar el texto o el idioma rompe la caja. |
| F5 | "Resetear día" borra retiros elegidos por la fecha escrita en la descripción. | Borrado por coincidencia de texto. |
| F6 | Todo lo que no es efectivo se suma como "transferencia" (débito, crédito, MercadoPago) y el cierre "transferencia" se registra con `method = 'transfer'`. | Mezcla de medios; el cierre no coincide con lo cobrado por cada medio. |
| F7 | "Entregar a …" (cierre manual) siempre registra efectivo (`closeCashBox` no manda medio). | — |
| F8 | "Bonificar" algo que no es turno ni solicitud **borra** la transacción. | — |
| F9 | Filtros (mes, año, estado, tipo, medio) en el navegador sobre las 1000 filas. | Filtrar un mes viejo no muestra nada aunque haya datos. |
| F10 | Visual: tarjetas con números sueltos (hoy/mes/año x 8 tipos), descripciones en inglés traducidas con un diccionario de frases, mezcla de clases utilitarias y BEM, contador rojo posicionado a mano, la tabla sin paginar. | Difícil de leer. |

### API
| # | Problema |
|---|---|
| A1 | `findFiltered` (lista) oculta los pendientes de turnos pasados que quedaron en "Llegó" (solo muestra pendientes de turnos `completed` o de hoy). |
| A2 | Estadísticas (`/finances/stats`): ~18 consultas por pedido; "transferencia" = todo lo que no es efectivo; retiros del mes/año sin filtrar `status`; la deuda incluye ausentes **sin confirmar** (contra la regla de la 41) y mezcla la parte de instituciones; el conteo de bonificados se multiplica por la cantidad de cobros del turno (`SUM(a.bonified)` sobre un JOIN). |
| A3 | `createTransaction` hace todo en JS (borrar pendientes, crear cobros, crear deuda por diferencia). `DELETE` y `PUT` de transacciones pagadas no dejan rastro de quién ni por qué (solo `transaction_audits` con montos). |
| A4 | Fechas: la API usa hora local (Buenos Aires) en JS; la base mezcla `NOW()`, `CURDATE()` y `UTC_TIMESTAMP() - 3h`. |

### Base
| # | Situación |
|---|---|
| B1 | Ya hay objetos de finanzas **que la app no usa**: vistas `view_daily_balances`, `view_daily_cash_reconciliation`, `view_daily_financial_summary`, `view_doctor_financial_health`, `view_patient_balances`; procedimientos `proc_pay_patient_debt`, `proc_pay_doctor_debt`, `sp_create_transaction`, `sp_mark_as_bonified`, `proc_apply_price_increase`; funciones `fn_calculate_service_price`, `fn_round_price`; `sp_book_appointment`. Varias tienen reglas viejas (p. ej. `view_daily_cash_reconciliation` usa `CURDATE()` en UTC y suma todo). |
| B2 | Sin restricciones: montos negativos, `type='withdrawal'` con `is_withdrawal=0` (o al revés), medios de pago escritos de cualquier forma, `status` libre. |
| B3 | Un cierre de caja es una fila de `transactions` con texto "Cierre": no hay forma de que la base impida dos cierres del mismo día, médico y medio. |
| B4 | Lo que sí usa la app: triggers de auditoría y de estado de pago (36/41), `v_appointment_details`, la cola (42–45) y los pagos de turno/institución (45). |

## 2. Propuesta (en la base primero)

**Migración 46 — cálculos de caja en la base (sin tocar datos)** — escrita y probada en local (`db/migrations/46_finance_cash_views.sql`, `aplicar_46.sh`). Además de lo listado: `sp_close_cash_day_quiet` (usado por el cierre masivo) y `fn_debt_state`.
- `fn_payment_channel(method)`: `cash` → efectivo; débito, crédito, transferencia, MercadoPago → su propio canal (se deja de mezclar).
- `fn_local_now()` / `fn_local_date()`: una sola definición de "hoy" (Buenos Aires).
- Vistas:
  - `v_cash_box`: caja actual por médico y medio, sobre **todo** el histórico (ingresos − gastos − entregas).
  - `v_cash_daily`: por día, médico y medio: ingresos, gastos, entregas, saldo y si quedó cerrado.
  - `v_cash_pending_closures`: días con saldo sin entregar (reemplaza el cálculo del navegador).
  - `v_finance_summary`: hoy / mes / año por médico y medio (reemplaza las ~18 consultas).
  - `v_debts`: deudas por origen (paciente de turno, institución, solicitudes, sin vínculo) con la regla de la 41 (ausente sin confirmar no debe).
- Procedimientos (sin transacción propia, como los de la 45):
  - Cierres: en la 46 por día (`sp_close_cash_day`, `sp_close_pending_days`); la 47 los reemplaza por `sp_close_cash_until`.
  - `sp_void_transaction(id, motivo, usuario)`: anular en vez de borrar un cobro pagado (queda en la historia y sale de la caja).

**Migración 47 — entregas a lo más viejo** (`47_finance_cash_fifo.sql`, `aplicar_47.sh`). Con la 46 aplicada, los días sin cerrar calculados día por día sumaban más que la caja (efectivo $810.000 vs $290.000) porque las entregas no siempre se registraron el mismo día. Regla nueva: por médico y medio, todo lo entregado cubre primero lo más viejo; los días que quedan sin cubrir suman exactamente la caja. Cerrar = `sp_close_cash_until(médico, hasta, medio, usuario)`: entrega todo lo pendiente hasta ese día en un movimiento por medio (reemplaza los cierres por día de la 46).

**Migración 48 — reglas en la base** (`48_finance_rules.sql`, `aplicar_48.sh`, escrita y probada 2026-12-07): CHECK en monto, estado, medio, tipo y coherencia de retiros; trigger que no deja borrar lo pagado; anula los pendientes que no corresponden (fn_debt_state = not_applicable). No se agregó índice único de cierres: con la 47 un cierre repetido solo deja la caja en negativo y se ve. Lo de abajo era el plan original.
- Tabla `cash_closures` (o columnas `closure_date`/`closure_channel` en los retiros) con índice único día+médico+medio: los duplicados quedan imposibles.
- Restricciones: `amount >= 0`, coherencia `type='withdrawal'` ⇔ `is_withdrawal=1`, medios y estados válidos (CHECK). Antes, limpiar lo que el diagnóstico muestre (con vista previa y respaldo, como siempre).
- Retirar (o documentar como obsoletos) los objetos de B1 que no se usan.

**API y pantalla (PR #779, 2026-12-07)**: hecho como se describe abajo. Los endpoints leen de esas vistas con filtros y paginación en el servidor; cierres y anulaciones = un `CALL` dentro de una transacción. Se quitan "Corregir duplicados" y "Resetear día" (la base ya no permite el problema).

**Pantalla**: arriba "Caja actual" por médico y medio (de `v_cash_box`) con "Entregar"; "Días sin cerrar" como lista (de `v_cash_pending_closures`) con "Cerrar todos"; resumen hoy/mes en pocas tarjetas claras; tabla paginada con filtros del servidor y descripciones en español guardadas así (no traducidas con un diccionario).

## 3. Urgente

- **F2 "Corregir duplicados"**: no tocarlo hasta el arreglo. Si hace falta antes, se puede corregir en el front para que deje el primer cierre de cada grupo (cambio de una línea).

## 4. Datos de producción (diagnóstico 2026-12-07, `diagnostico_finanzas_2026-12-07_105749.txt`)

- 2134 transacciones (2026-01-02 → 2027-02-12; 4 con fecha futura). Un solo médico con caja: doctor 10.
- **Caja de la doctora 10:** histórico completo efectivo **$290.000** / otros medios **$1.520.000**; lo que calcula la pantalla con las últimas 1000 filas: efectivo **$70.000** / otros **$1.350.000**. El botón "Entregar a…" propone el número equivocado.
- Tres tipos de ingreso para lo mismo: `income`, `income_appointment`, `income_patient`. Medios usados: `cash`, `transfer`, `bonified`, `on_account` (y 1 `credit`).
- 5 cobros `paid` con medio `on_account` ($265.000) compensados por 3 retiros `on_account` ($265.000) en enero: plata que no existió; netea 0.
- Cierres: ~1 por día y medio, sin duplicados. 8 retiros de efectivo sin la palabra "Cierre" (entregas manuales, may–jun). **Abril 2026 no tiene ningún cierre ni entrega** (revisar si hubo actividad).
- **Pendientes ($71,4 M en total), por estado del turno:**
  - cancelados 227 ($13.436.500) + 3 de institución ($140.000) + suspendido 1 ($60.000): no deben (regla 41: `no_charge`), pero el cobro sigue `pending`.
  - completados 121 ($7.371.000): en su mayoría turnos de más de 90 días cerrados como `paid` en el cierre administrativo; el cobro quedó `pending`.
  - pendientes/confirmados/reprogramados 185 ($13.210.000): turnos futuros (deuda generada al reservar; no es deuda todavía).
  - 25 sin vínculo ($1.335.000) y 7 de solicitudes ($70.000).
- "Deuda total" de las tarjetas: **$8.956.000**, que sale casi toda de turnos ya cerrados como pagados y de cobros sin vínculo. La deuda real de turnos en la lista de deudores es de 10 turnos.
- 2 pagos adelantados sin imputar ($120.000). Sin montos negativos ni retiros raros.
- Objetos sin uso confirmados en producción (sección 14): 2 funciones, 6 procedimientos, 5 vistas `view_*` de finanzas.
