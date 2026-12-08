# Bitácora de base de datos — diciembre 2026

Registro de lo hecho sobre la base de producción entre el 5 y el 7 de diciembre de 2026, el estado en que quedó, y lo que falta en la API y el front para acompañarlo.

> Sin credenciales, hosts, puertos ni datos de pacientes. Los respaldos y resultados crudos están fuera del repo, en el equipo de quien operó (`~/audit_out_secretary/`).

## 1. Cómo es producción

| Qué | Valor |
|---|---|
| Contenedor de la base | `secretary-legacy-db` (MariaDB 10.6) |
| Base | `clinical_management` |
| La usa | `secretary-legacy-server`. La app nueva (`secretary-server-prod`, en prueba) quedó apagada el 2026-12-07 con reinicio automático desactivado (`apagar_app_nueva_prod.sh`, `revertir` para volver); su instalación de desarrollo (`secretary-server-dev`) usa `db-dev` |
| Desarrollo | `secretary-db-dev` / base `test_clinical` (no es producción) |
| Acceso | alias SSH `cima-rpi-public` / `cima-rpi` (ver `ACCESO.md`) |
| Zona horaria del servidor | -03 (hora Argentina), igual que los turnos. La copia local `cimadb-audit` está en UTC. |

No existe ningún contenedor `cimadb`. La auditoría del 2026-12-06 se corrió por error contra la copia local `cimadb-audit` (cargada sin triggers); de ahí salió el falso "0 triggers".

## 2. Cronología

### 2026-12-05
- Acceso SSH recuperado y endurecido (solo clave, sin root, fail2ban con LAN y Tailscale en lista blanca).
- Backup diario cifrado (07:00 ART, retención 7 días) y script de prueba de restauración.
- Migración **36** aplicada: triggers de auditoría de `transactions`, `trg_office_rental_insert`, índices y FK `fk_transaction_rental`.

### 2026-12-07 — auditoría contra producción
- Queries `db/analysis/queries/01`–`06` corridas contra producción. Resultados en `hallazgos.md` → *Resultados en producción*.
- Confirmado: migración 36 instalada (4 triggers, FK e índices).
- `sp_book_appointment` y `sp_sync_appointment_payment_status` de producción son idénticos a `db/schema/01-schema.sql`.
- Pacientes sin DNI (3192 de 3350): **esperable**. La lista se importó sin DNI y se completa a mano al contactar al paciente.

### 2026-12-07 — limpieza de datos (con respaldo y archivo en `deleted_appointments`)
| Acción | Filas | Motivo |
|---|---:|---|
| Borrados turnos con `patient_id` NULL | 67 | Sin paciente, sin cobros ni recetas. 66 tenían evento en Google Calendar (quedaron en el calendario, todos pasados). |
| Borrados turnos duplicados de la migración de datos | 379 | La migración del 2026-11-18 08:40:50 dejó turnos de mar–abr 2026 amontonados a las 09:00/12:00 (hasta 124 en el mismo horario). Se borraron solo los que no tenían cobros, recetas, licencias ni avisos. |
| Cancelado el turno 1346 | 1 | Compartía horario con el 1334 (ambos con receta). Se conserva el 1334. |

| Cierre de turnos de más de 90 días (anteriores al 2026-09-08) | 422 | Decisión del consultorio: "el lío está hecho", no se revisa el balance. Pendiente/confirmado confirmado o con pago → `completed` + `paid` (143); pendiente sin confirmar ni pago → `cancelled` + `no_charge` (141, con motivo "Cierre administrativo…"); atendidos no pagados → `paid` (104, incluye 8 parciales); cancelados/suspendidos/ausentes sin confirmar → `no_charge` (o `paid` si tenían pago). No se tocaron cobros. Valores previos en la tabla `cierre_turnos_2026_12_07` (revertir: `cerrar_turnos_mas_90.sh revertir`). Respaldo `pre_cierre_90_2026-12-07_052152.sql.gz`. |
| Cierre de turnos importados sin gestionar | 141 | La importación del 2026-11-18 trajo turnos del doctor 10 (8/9 al 18/11) como pendiente/confirmado sin la gestión del sistema viejo (148 de los 153 pasados sin cerrar de ≤90 días). Confirmado o con pago → `completed/paid` (46); pendiente sin pago → `cancelled/no_charge` (95). Tabla `cierre_turnos_importados_2026_12_07`, respaldo `pre_cierre_importados_2026-12-07_053530.sql.gz`. Quedan 12 para la cola. |
| Ajuste de arqueo (aplicado 2026-12-07) | 2 entregas: ids 4659 (efectivo $290.000) y 4660 (transferencia $1.520.000), doctora 10 | La plata de los días anteriores se entregó pero no todas las entregas se registraron (el arqueo de la pantalla no se usaba porque calculaba mal). Pedido 2026-12-07: empezar la caja en 0 desde hoy. `ajustar_arqueo_2026_12_07.sh` registra con `sp_close_cash_until(NULL, ayer, NULL, …)` una entrega por médico y medio, fechada 06/12, descripción "… - Ajuste de arqueo: entregas anteriores no registradas". Lo cobrado desde el 07/12 no se toca. Caja después: $0 en ambos medios. Respaldo `pre_ajuste_arqueo_2026-12-07_113853.sql.gz`. Para deshacer: borrar las transacciones 4659 y 4660. |
| Estado de pago vacío → sin cargo (≤90 días) | 21 | 17 ausentes sin confirmar, 3 suspendidos, 1 cancelado. Tabla `cierre_turnos_2026_12_07_b`, respaldo `pre_ajuste_hasta_90_2026-12-07_053617.sql.gz`. Los atendidos sin pago (10) quedan para la cola. |

Turnos: 2089 → 2022 → 1643. Resultado del cierre: 175 `completed/paid`, 1 `arrived/paid`, 154 `cancelled/no_charge`, 4 `cancelled/paid` (pendientes que ya figuraban pagados sin cobro: se respetó "si están pagados, están pagados"), 63 `suspended/no_charge`, 1 `suspended/paid`, 24 `absent/no_charge`.

### 2026-12-07 — migraciones

- Migración 42 aplicada (respaldo `pre_42_2026-12-07_071403.sql.gz`): turnos sin cambios, 25 avisos abiertos (13 `payment_status`, 12 `past_appointment_open`). `event_scheduler` encendido con `SET GLOBAL` (no sobrevive un reinicio de la base).
| Migración | Qué hace | Estado |
|---|---|---|
| 38 `appointments_unique_active_slot` | Columna `active_slot` + índice único `(doctor_id, active_slot)`: no puede haber dos turnos activos del mismo doctor en el mismo horario. Cancelado/ausente/suspendido/reservado liberan el horario. | **Aplicada en producción** |
| 39 `sp_book_appointment_require_patient` | `sp_book_appointment` rechaza turnos sin paciente (`patient_required`) y traduce el choque de la 38 a `slot_already_taken`. | **Aplicada en producción** |
| 40 `appointments_payment_status_no_charge` | Nuevo estado de pago `no_charge` (sin cargo: no pagó y no debe) en `appointments` y `deleted_appointments`. | **Aplicada en producción** (con el cierre de >90 días) |
| 41 `appointment_payment_status_rules` | El estado de pago deja de depender de `appointments.cost` (que casi siempre es 0). Reglas en la sección 3. Recalcula al cargar un cobro y al cambiar el estado del turno. | Incluye `no_charge` y "pagado queda pagado". **Aplicada en producción** (2026-12-07, respaldo `pre_41_2026-12-07_062952.sql.gz`). La API legacy la usa desde el PR #769, desplegado el mismo día. Quedan 13 turnos cuyo estado guardado difiere de la regla (para la cola). |
| 42 `pending_reviews_queue` | Cola `pending_reviews` + evento horario que detecta pendientes de revisión. No modifica turnos. | Probada en copia local. **Pendiente de aplicar.** |
| 45 `appointment_patient_payment` | "Pagar" del turno: la base sabe cuánto debe cada parte (`fn_appointment_patient_pending`, `fn_appointment_institution_pending`) e imputa los pagos (`sp_pay_appointment_debt` del paciente, `sp_pay_institution_debt` de la institución; sin transacción propia, la maneja la API). Deudor = el **paciente** debe algo; aviso nuevo `institution_debt`. No modifica turnos ni cobros. | **Aplicada en producción** (2026-12-07, respaldo `pre_45_2026-12-07_103812.sql.gz`): turnos y cobros sin cambios; la cola quedó igual (10 deudores, todos con deuda propia; ninguna deuda de institución en los últimos 90 días; ningún pendiente con institución y paciente cargado). App: PR #778, mergeado y desplegado en la RPi el 2026-12-07. |
| 46 `finance_cash_views` | Cálculos de Finanzas en la base (diagnóstico en `finanzas-diagnostico.md`): `fn_payment_channel` (medios separados; bonificado y "a cuenta" no son plata), `fn_cash_delta`, `fn_debt_state` (owed / scheduled / not_applicable / unlinked); vistas `v_cash_movements`, `v_cash_daily`, `v_cash_box` (caja sobre todo el histórico), `v_cash_pending_closures`, `v_finance_summary`, `v_debts`, `v_debt_summary`; procedimientos `sp_close_cash_day`, `sp_close_pending_days`, `sp_deliver_cash` (no deja entregar más de lo que hay), `sp_void_transaction` (anular en vez de borrar, estado `void`). No modifica datos. | **Aplicada en producción** (2026-12-07, respaldo `pre_46_2026-12-07_111740.sql.gz`): turnos y cobros sin cambios. Caja doctora 10: efectivo $290.000, transferencia $1.520.000 (coincide con el diagnóstico). Deuda real (`owed`) $705.000 (10 turnos $645.000 + 6 solicitudes $60.000) contra $8.956.000 de la tarjeta actual. **Problema:** `v_cash_pending_closures` calcula cada día por separado y lista 26 días desde enero que suman más que la caja (efectivo $810.000 vs $290.000): las entregas no siempre caen el mismo día. Propuesta 47: imputar entregas a lo más viejo primero. La app todavía no usa la 46. |
| 47 `finance_cash_fifo` | Las entregas cubren primero lo más viejo: `v_cash_pending_closures` reparte la caja entre los últimos días sin entregar (por médico y medio, la suma de los días = la caja; un gasto posterior se paga con lo más viejo que quedó); `v_cash_box` con días pendientes según esa regla. `sp_close_cash_until(médico\|NULL, hasta, medio\|NULL, usuario)` = "entregar hasta tal día" (un movimiento por médico y medio, fechado en el día que cierra) y reemplaza a `sp_close_cash_day`, `sp_close_cash_day_quiet` y `sp_close_pending_days`. No modifica datos. Probada en local (entregas atrasadas, gasto mayor que el cobro del día, cierres parciales y totales, rollback y reaplicación). | **Aplicada en producción** (2026-12-07, respaldo `pre_47_2026-12-07_113350.sql.gz`): turnos y cobros sin cambios; días sin cerrar = caja. Doctora 10: efectivo $290.000 en 2 días (02/12 y 04/12), transferencia $1.520.000 en 6 días (27/11 a 04/12). 27/11, 30/11 y 01/12 tienen su entrega del mismo día pero figuran pendientes: esas entregas cubrieron días más viejos que habían quedado sin entregar (el total es el correcto; qué días se muestran es efecto de la regla). |
| 48 `finance_rules` | Reglas fijas en `transactions`: CHECK de monto >= 0, estado paid/pending/void, medio conocido, tipo income/expense/withdrawal, `type = withdrawal` ⇔ `is_withdrawal = 1`; trigger `trg_transactions_keep_paid` (lo pagado no se borra, se anula). Limpieza: los pendientes con `fn_debt_state = not_applicable` (turno cancelado, suspendido, ausente sin confirmar, ya pagado o bonificado; solicitud ya pagada) pasan a `void` con "[ANULADA … por limpieza: motivo]" y quedan en `limpieza_pendientes_2026_12_07` para el rollback. No toca pendientes sin vínculo ni de turnos por venir. Requiere el PR #780 desplegado (saca el estado "Parcial"). Probada en local (reglas, trigger, procedimientos de caja y pago, rollback y reaplicación, `aplicar_48.sh`). | **Aplicada en producción** (2026-12-07, respaldo `pre_48_2026-12-07_132803.sql.gz`, PR #780 desplegado antes): 0 filas fuera de las reglas; 346 pendientes anulados ($20.552.500: 230 de turnos cancelados $13.576.500, 114 de turnos ya pagados $6.906.000, 1 suspendido $60.000, 1 solicitud ya pagada $10.000). Turnos sin cambios, caja $0 sin cambios, deuda real $705.000 sin cambios. Quedan: 16 deudas reales ($705.000), 185 de turnos por venir ($13.210.000), 25 sin vínculo ($1.335.000). |
| 49 `appointments_out_of_hours` | Sobreturno calculado en la base (`fn_appointment_out_of_hours`: fuera de bloque, en pausa o feriado) con triggers en `appointments`, `doctor_schedules` y `active_holidays`; recalcula la marca de 90 días y futuros y la pausa negativa (en `correccion_sobreturnos_2026_12_07`); CHECK de configuración en `doctors` y `doctor_schedules`. No rechaza superposiciones. Probada en local (triggers, guardado de horario como la app, feriados, reglas, rollback, `aplicar_49.sh`). Ver sección 3b. | **Aplicada en producción** (2026-12-07, respaldo `pre_49_2026-12-07_162344.sql.gz`): 362 marcas corregidas (358 sobreturno → en horario, 4 en horario → sobreturno) y la pausa del doctor 14 de -1 a 0. Turnos, caja ($0) y deuda real ($705.000) sin cambios; marca coherente en todos los turnos de 90 días y futuros. Doctor 10: 315 turnos activos en horario y 162 sobreturnos. Falta mergear el PR #783. |
| 50 `free_slots_by_start` | Grilla de horarios en la base (`sp_build_slot_grid`) usada por `sp_get_free_slots` ("Próximo libre", misma firma) y por `sp_calendar_stats` (contador del calendario mensual, antes en la API). Un horario de la grilla está ocupado si un turno activo **empieza** dentro de él: los turnos encajados no crean libres ni ocupan el horario siguiente. No se ofrecen horarios que empiezan en una pausa ni sobreturnos que empiezan dentro de un bloque. No modifica datos. Probada en local (libres antes/después, contador, rollback idéntico por MD5, `aplicar_50.sh`). | **Aplicada en producción** (2026-12-07, respaldo `pre_50_2026-12-07_213131.sql.gz`). Doctor 10, próximos 14 días: ningún horario libre en horario antes ni después (agenda llena); sobreturnos libres algo más (9/12: 4→5, 10/12: 3→5, 11/12: 6→7, 14/12: 5→6, 15/12: 6→7). Contador del mes: 0 libres en horario todos los días hábiles, con 4 o 5 turnos por día. App: PR #785 mergeado. |
| 51 `limpieza_vistas_deleted_appointments` | Reemplaza a la 37 (que no se aplica). Borra 3 vistas de finanzas sin uso en ninguna app ni en la base (`view_doctor_financial_health`, `view_daily_financial_summary`, `view_daily_cash_reconciliation`); `deleted_appointments`: clave primaria en `id` y estado `arrived`. No modifica datos ni purga `transaction_audits`. Probada en local (aplicar, rollback con vistas idénticas por MD5, reaplicar, `aplicar_51.sh`). | **Aplicada en producción** (2026-12-08, respaldo `pre_51_2026-12-08_024210.sql.gz`): 3 vistas borradas, PK en `deleted_appointments` (469 filas, sin cambios) y estado `arrived`. La app legacy respondió OK. |

Todas tienen rollback en `db/migrations/*_rollback.sql`.

## 3b. Horarios y sobreturnos (revisión 2026-12-07)

Revisión de solo lectura en producción (`revisar_horarios.sh`, 90 días atrás y futuro):
- Solo el doctor 10 tiene turnos (477 activos). El doctor 14 tiene 2 bloques y ningún turno, con `break_duration = -1`.
- `is_out_of_hours` no servía: 467 de 477 marcados como sobreturno, 309 de ellos dentro del horario; 4 fuera de horario sin marca. La mandaba la pantalla y solo se usa para mostrar y para estadísticas (no para precios).
- Un tercio de los turnos (162) cae fuera de los bloques. Lunes: virtuales a las 07:30 y 13:30, fuera del bloque 08:30–13:30.
- 131 pares de turnos activos se superponen (42 futuros, el más cercano a 15 minutos). Los turnos arrancan a las :00 (257), :30 (161), :15 (57) y :45 (2).
- La migración 38 casi no molesta: 3 horarios con dos turnos en el mismo minuto, 1 activo.

Reglas acordadas con el usuario:
- La duración configurada es orientativa: los turnos se dan según disponibilidad y criterio del día. Dos o tres turnos en una hora son válidos. **La base no rechaza superposiciones.**
- Lunes del doctor 10: 08:30–13:30 está bien. Lo que cae fuera es sobreturno.
- Sobreturno = turno fuera de los bloques del médico (por ahora). Puede ampliarse a turnos encajados en una hora ocupada.

Migración 49 (`49_appointments_out_of_hours.sql`):
- `fn_appointment_out_of_hours`: sobreturno = fuera de bloque, en pausa o en feriado.
- Triggers en `appointments` que fijan la marca siempre; triggers en `doctor_schedules` y `active_holidays` que la recalculan de hoy en adelante o del día del feriado.
- Recalcula la marca de los últimos 90 días y futuros, y pasa la pausa negativa a 0; todo queda en `correccion_sobreturnos_2026_12_07`.
- CHECK en `doctors` (duración > 0, pausa >= 0, rango de sobreturnos) y en `doctor_schedules` (día 0..6, fin > inicio).
- Probada en local (incluido rollback). **Aplicada en producción el 2026-12-07** (ver tabla de migraciones). Falta mergear el PR #783 (la API deja de mandar la marca y muestra los rechazos de la base al guardar médicos).

Pantalla: botón "Otro turno en este horario" en la agenda del día (PR #785). "Próximo libre" y el contador mensual siguen la grilla de la configuración; un horario está ocupado si un turno empieza en él (migración 50).

## 3. Reglas de negocio acordadas (estado de pago del turno)

Pedir un turno no genera deuda. El precio puede cambiar hasta el día de atención y se avisa al paciente en la confirmación.

| Situación del turno | Estado de pago |
|---|---|
| Reservado / confirmado / reprogramado, sin pagar | `pending` |
| Pagó por adelantado (todo / parte) | `paid` / `partial` |
| Atendido (`arrived`, `completed`) sin pagar | `debt` |
| Atendido con pago parcial | `partial` |
| Confirmó y no vino (`absent` con `confirmed_at`) | `debt` (monto completo) |
| Faltó sin confirmar, cancelado, suspendido | `no_charge` (sin cargo) |
| Ya figura `paid` | sigue `paid` ("si están pagados, están pagados") |
| Atendido sin pago (90 días o menos) | va a la cola: decide la secretaría (no se da por pagado ni se marca deuda por programa) |
| Turnos de más de 90 días | cerrados el 2026-12-07 sin revisar balance (sección 2) |
| Bonificado (`method = 'bonified'`) | `paid` |
| Sin transacciones | `pending` |

**Las correcciones de datos existentes no se hacen por programa.** La base detecta diferencias y las anota en una cola; una persona revisa y resuelve (puede haber pagos que no se anotaron o estados que no se cambiaron).

## 4. Cola de pendientes de revisión (migración 42)

- **Disparador:** fecha y hora actual. El evento `ev_refresh_pending_reviews` corre `sp_refresh_pending_reviews()` cada hora.
- **Detecta:**
  - `payment_status`: el estado de pago no coincide con la regla. Guarda valor actual y sugerido.
  - `past_appointment_open`: el día del turno ya terminó (hora Argentina) y sigue `pending` o `confirmed`.
- **Cierra el aviso solo** (`resolution = 'auto_closed'`) cuando alguien corrigió el turno o el turno se borró. Nunca cambia el turno.
- Un aviso abierto por turno y tipo.
- **No se puede "dejar como está"** (decisión 2026-12-07: "tarde o temprano se debe resolver"). Un aviso se cierra solo corrigiendo el turno (aceptar la sugerencia, registrar el cobro, cambiar el estado) o al salir de la ventana. La 42 tenía la excepción `kept`; la quita la migración 43.
- **Deudores** (migración 44, regla 2026-12-07: "se debe mantener en lista los deudores porque es fácil rastrearlos para conseguir el pago"): aviso `debt` para turnos atendidos (o confirmados que no vinieron) con cobro pendiente. Queda abierto hasta que se registra el pago o se bonifica. Los que figuran `paid` no entran. En la app la lista solo tiene "Ver turno": todo se corrige en la ventana del turno.
- **Paciente e institución por separado** (migración 45, 2026-12-07): convención de `v_appointment_details`: un cobro del turno con `institution_id` es la parte de la institución; sin `institution_id`, la del paciente. El deudor (`debt`) cuenta solo lo del paciente: quien pagó su parte no queda como deudor porque la institución no pagó. Las deudas de institución tienen su propio aviso (`institution_debt`, "<Institución> debe $X del turno del …"), con la misma condición de turno atendido o confirmado que no vino; se cierra solo cuando la institución paga desde Instituciones. En la app: filtro "Deudas de instituciones" y botón "Cobrar a la institución".
- **En la app legacy** (PR #772): pantalla "Para revisar" y `/api/reviews`. La app refresca la cola al consultarla (contador cada 5 min, lista siempre), así que funciona aunque el evento no corra. "Aplicar sugerencia" llama a `sp_sync_appointment_payment_status`; los turnos pasados se cierran con el cambio de estado normal.
- **Ventana:** una sola bandeja con los turnos de los últimos 90 días (y los futuros, para el estado de pago). Configurable en `system_settings.review_window_days`. Lo más viejo no se revisa: si un aviso queda fuera de la ventana sin resolverse, se cierra solo con la nota "Superó la ventana de revisión".
- Al aplicarla entrarían ~164 avisos de estado de pago (113 son solo `NULL → pending`; 29 atendidos sin pagar → `debt`; 14 reservados que figuraban `debt` → `pending`; 6 figuran pagados sin pago vinculado al turno) más los turnos pasados sin cerrar.
- Vista previa del 2026-12-07: 437 turnos pasados sin cerrar (238 `pending`, 199 `confirmed`) además de los 164 de estado de pago.
- **Requiere `event_scheduler = ON`.** En producción está en OFF (verificado 2026-12-07). El script de aplicación lo verifica y ofrece encenderlo, pero para que sobreviva a un reinicio hay que agregar `--event-scheduler=ON` al servicio `secretary-legacy-db` en el docker-compose de la RPi.

## 5. Dependencias en la API (no se tocó todavía)

| # | Dónde | Qué falta | Por qué |
|---|---|---|---|
| A1 | `services/api/services/appointments/bookingService.js` | Mapear `patient_required` a 400 con mensaje claro. | Hoy llega como 500. |
| A2 | `modificationService.js` (reprogramar / cambiar estado) | Capturar `ER_DUP_ENTRY` (1062) sobre `uq_appointments_doctor_active_slot` y devolver 409 "horario ocupado". | Reprogramar o reactivar un turno a un horario ocupado ahora lo rechaza la base. |
| A3 | Creación de turnos en producción | Averiguar por qué 107 de los 111 turnos creados después de la migración **no** pasaron por `sp_book_appointment` (tienen cobro `income_patient` creado aparte y `cost = 0`). Unificar la creación en el SP o replicar la validación de paciente. | La migración 39 solo protege el camino del SP. La 38 sí protege todos. El código que corre en la RPi puede no ser el del repo. |
| A4 | `modificationService.js:84` y todo `UPDATE appointments SET status` | Revisar que no escriba `payment_status` a mano al cambiar el estado: con la 40, el trigger `trg_appointment_payment_status_on_change` lo calcula y pisa lo que venga en el mismo UPDATE. | Evitar dos fuentes de verdad. |
| A5 | `validators/appointmentSchemas.js` | El enum dice `partially_paid`; la base usa `partial`. | Inconsistencia de nombres. |
| A6 | `financeService.js:214` | Ya llama a `sp_sync_appointment_payment_status`: con la 40 aplica la regla nueva sin cambios. | Solo verificar. |
| A7 | Cola de revisión | Endpoints: contar abiertos, listar (filtro por `kind`), resolver (`accepted` / `kept` / `corrected`, con `resolved_by` y nota). Resolver un `payment_status` como "estaba pagado" debe registrar el cobro por el flujo normal de finanzas, no editar el estado a mano. | Migración 41. |
| A8 | Aumentos de precio | Verificar si el proceso de aumentos (`price_adjustment_*`, `price_variation_notices`) actualiza el monto de los cobros pendientes "a cuenta" de turnos futuros. | El cobro pendiente es el precio estimado. |
| A9 | `sp_book_appointment` | Usar `virtual_consultation_price` para turnos virtuales (si es > 0; si no, el presencial). | Hoy siempre cobra el presencial. Sin impacto mientras los dos precios sean iguales. |
| A10 | Sincronización con Google | 21 pendientes en `google_sync_queue` con 3–4 días. Revisar logs de `secretary-server-prod`. | Posible sincronización trabada. |
| A12 | Estado `no_charge` | Aceptarlo en validadores, filtros, reportes y deudas; no tratarlo como pendiente de cobro. | Migración 40, ya en producción con 241 turnos. |
| A11 | Listener de WhatsApp (`listeners/appointmentListeners.js`) | Usa `patientData.full_name` sin verificar que exista. | Con la 39 ya no deberían crearse turnos sin paciente por el SP, pero ver A3. |

## 6. Dependencias en el front (no se tocó todavía)

| # | Qué |
|---|---|
| F1 | Cartel "Hay N pendientes de revisión" para admin y secretaría (usa A7). |
| F2 | Pantalla de la cola: lista por tipo, valor actual / sugerido, motivo, y acciones (aceptar sugerencia, dejar como está, corregir con nota; "estaba pagado" abre el registro de cobro). |
| F3 | Mensajes claros para turno sin paciente (A1) y horario ocupado al reprogramar o reactivar (A2). |
| F5 | Mostrar `no_charge` como "Sin cargo" (ya hay 241 turnos así). Acciones masivas en la cola ("marcar todos los de este día"). |
| F4 | Mostrar el estado de pago con la semántica nueva: `debt` solo para atendidos sin pagar o "confirmó y no vino". Revisar colores (Google Calendar pinta `debt` y `partial` en rojo). |

## 7. Pendientes de operación

- **Cambiar la contraseña root de MariaDB** (quedó expuesta en una conversación) y actualizar el `.env` de los dos servidores.
- Usuario de base propio para la app en lugar de root; recrear rutinas sin `DEFINER=root@%`.
- ~~`event_scheduler=ON` persistente~~: hecho el 2026-12-07. PR #782 (compose con `--event-scheduler=ON`) desplegado y `legacy-db` recreada con `scheduler_persistente.sh` (respaldo `pre_scheduler_2026-12-07_150105.sql.gz`). La base corre con `mariadbd --event-scheduler=ON`, el programador quedó en ON y la app respondió.
- ~~Rama local `development` con commits viejos con datos de acceso~~: alineada con `origin/development` el 2026-12-07. Borrar la rama local `backup/pre-limpieza-db-auditoria` cuando no haga falta (no subirla).
- Migración 37 (PK en `deleted_appointments`, purga de `transaction_audits`) nunca se aplicó. `deleted_appointments` ahora tiene 469 filas con ids únicos; además no admite el estado `arrived`. Reemplazada por la 51 (sin la purga).

## 8. Otros hallazgos abiertos

- **App nueva vs legacy (2026-12-07):** la app nueva (monorepo en `development`) tiene casi todas las rutas del legacy más WhatsApp (bridge, turnos pedidos por WhatsApp, envíos, sugerencias con IA), aumentos de precio por inflación, documentos para la IA, permisos por usuario y notas de audio. Le falta todo lo hecho en la base del 40 al 50 (caja, pagos del turno, cola, sobreturno, turnos encajados) y calcula la caja en el servidor con `view_daily_balances`. La imagen que corría en la RPi (27/11) no coincide con el código del repo (limpiado el 6/12). Decisión: el legacy sigue siendo la app de producción; la app nueva se desconectó de la base de producción. Si se pasa a la app nueva, sus pantallas tienen que llamar a los procedimientos de la base, no recalcular.
- **Objetos "sin uso":** la app nueva usaba 11 de los 15 objetos marcados sin uso (`proc_pay_patient_debt`, `proc_pay_doctor_debt`, `sp_create_transaction`, `sp_mark_as_bonified`, `sp_book_appointment`, `proc_apply_price_increase`, `fn_round_price`, `fn_calculate_service_price`, `view_daily_balances`, `view_patient_balances`, `view_recent_patients`); `view_patients_extended` la usa `sp_search_patients`. Sin uso en ninguna app ni en la base: `view_doctor_financial_health`, `view_daily_financial_summary`, `view_daily_cash_reconciliation` (se borran con la 51). Los otros 12 quedan hasta decidir si se pasa a la app nueva.

- **"Pagar" del turno (resuelto en código, migración 45 + PR #778):** proponía el precio de lista y `createTransaction` borraba todos los pendientes del turno, incluida la parte de la institución (turno 3234: pagó $40.000, debía $40.000, el modal ofrecía $80.000). Ahora cobra lo que debe el paciente, en la base.
- **`sp_book_appointment` marca la parte del paciente con `institution_id`** (la API no lo usa: reserva con `bookingService.generateDebt`, que deja la parte del paciente sin institución). Si algún día se usa, contradice la convención de la 45. `aplicar_45.sh` lista los pendientes con institución y paciente cargado para detectar filas así.
- El reparto paciente/institución al reservar lo hace la API en JS (`calculatePrice` + `generateDebt`); la base tiene `fn_calculate_service_price` sin usar. Pasarlo a la base queda pendiente.

- **Horarios del médico (pendiente, pedido 2026-12-07):** revisar la configuración de horario de cada médico y las variantes de negocio que cambian las reglas fijas (sobreturnos, lunes virtuales desde 8:30 del doctor 10, fuera de horario, `force_hour_alignment`). Puede chocar con el turno único por horario (migración 38): un sobreturno en un horario ocupado hoy lo rechaza la base y la API responde 409.
- 1412 turnos con `cost = 0` no bonificados: el costo real está en las transacciones. Decidir si `cost` se completa o se deja de usar.
- 239 cobros pagados y 32 pendientes `income_patient` sin turno vinculado ($4,6 M): pueden explicar turnos que figuran sin pago.
- 58 tokens de paciente huérfanos (expirados), 10 teléfonos de pacientes inexistentes, 1 factura sin transacción.
- Rutinas con `DEFINER=root@%` (2) y `root@localhost` (14); vistas con `root@localhost` (9).
- 6 tablas con `utf8mb4_unicode_ci` (resto `utf8mb4_general_ci`).

## 9. Scripts usados (fuera del repo, en `Claude outputs/`)

Todos piden la contraseña root al correr y no la guardan. Los que modifican producción tienen vista previa de solo lectura, respaldo previo y confirmación escrita.

| Script | Uso |
|---|---|
| `run_audit_queries.sh` | Queries 01–06 contra producción |
| `preflight_38_39.sh`, `detalle_duplicados.sh`, `revision_cobros_turnos*.sh` | Diagnóstico (solo lectura) |
| `borrar_turnos_sin_paciente.sh`, `borrar_importacion_duplicada.sh`, `cancelar_turno_1346.sh` | Limpiezas de la sección 2 |
| `aplicar_38_39.sh` | Aplicó 38 y 39 |
| `vista_turnos_viejos.sh` | Antigüedad de lo que entraría a la cola (solo lectura) |
| `cerrar_turnos_mas_90.sh` | Aplicó 40 y cerró los 422 turnos de más de 90 días (`revertir` disponible) |
| `origen_pasados_sin_cerrar.sh` | Origen de los turnos pasados sin cerrar (solo lectura): 148 de 153 venían de la importación del 2026-11-18, todos del doctor 10 |
| `cerrar_turnos_hasta_90.sh` | Estado de pago vacío → `no_charge` en cancelados/suspendidos/ausentes de ≤90 días (21 turnos) |
| `cerrar_turnos_importados.sh` | Cierra turnos importados con fecha anterior a la importación que siguen pendiente/confirmado: confirmado o con pago → `completed/paid`; resto → `cancelled/no_charge` |
| `aplicar_45.sh` | Vista previa: deudores que salen (solo deuda de institución), deudores que siguen con lo del paciente, deudas de institución que entran, pendientes con institución y paciente cargado. Con `ejecutar`: respaldo, aplica 45, refresca la cola y verifica que turnos y cobros no cambiaron |
| `aplicar_42.sh` | Vista previa de los avisos que entrarían; con `ejecutar`: respaldo, aplica 42, primera carga de la cola y ofrece encender el `event_scheduler` |
| `scheduler_persistente.sh` | Vista previa: `@@event_scheduler`, eventos y si el compose de la RPi ya tiene el flag. Con `ejecutar`: respaldo, recrea solo `legacy-db` (apagado ordenado), espera healthcheck y verifica el programador y la app |
| `revisar_horarios.sh` | Horarios de cada médico y uso real (solo lectura); salida en `~/audit_out_secretary/horarios.txt` |
| `aplicar_49.sh` | Vista previa: reglas de configuración y cuántas marcas de sobreturno cambiarían por médico. Con `ejecutar`: respaldo, aplica 49, verifica turnos, caja y deuda sin cambios y la marca coherente |
| `aplicar_50.sh` | Vista previa: horarios libres por día del médico (14 días) con la versión actual y si `sp_get_free_slots` es la versión conocida (MD5). Con `ejecutar`: respaldo, aplica 50 y compara los libres antes y después, más el contador del mes |
| `aplicar_51.sh` | Vista previa: si las 3 vistas tienen la definición conocida (MD5, la que recrea el rollback), si algo de la base las usa y estado de `deleted_appointments` (filas, ids repetidos o nulos, PK). Con `ejecutar`: frena si la app nueva "prod" está prendida o la 51 ya está aplicada; respaldo, aplica 51 (rollback si falla) y verifica |
