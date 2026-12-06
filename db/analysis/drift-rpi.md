# Drift repo ↔ RPi de producción

> Medido el 2026-12-05 sobre la RPi de producción (`clinical_management`) y contrastado
> contra la base fusionada `clinical_merged` usada para regenerar `db/schema/01-schema.sql`.
> Solo lectura: este documento describe, no aplica cambios.

## Entorno

| Dato | Valor |
|---|---|
| Host | RPi 5 Model B Rev 1.1, `aarch64`, serial `65d9e820d13a2fe4`, hostname `raspberrypi` |
| Red | LAN `192.168.0.200`, Tailscale `100.115.139.50`, público `cimasalud.duckdns.org:2223` |
| SSH | sshd `0.0.0.0:2222` (interno); el router publica `2223`. Alias `cima-rpi` / `cima-rpi-public` |
| MariaDB prod | `10.6.28-MariaDB-ubu2204`, contenedor `secretary-legacy-db`, base `clinical_management` |
| Servidor prod | `secretary-server-prod` → `DB_HOST=secretary-legacy-db`, `DB_NAME=clinical_management` |
| MariaDB de auditoría | contenedor local `cimadb-audit` con `clinical_prod`, `clinical_live`, `clinical_merged`, `clinical_work` |

## Conteo de objetos

| Objeto | RPi viva | `db/schema/01-schema.sql` (nuevo) |
|---|---:|---:|
| Tablas | 46 | 46 |
| Vistas | 9 | 9 |
| Procedimientos | 14 | 14 |
| Funciones | 2 | 2 |
| Triggers | 4 | 4 |
| Columnas | 640 | 640 |
| Índices (distintos, sin PK) | 86 | 86 |
| FKs | 53 | 53 |

Aplicado en producción el **2026-12-05** con la migración
`services/api/scripts/migrations/36_rpi_audit_triggers_indexes_fk.sql`: los 4 triggers, los 8
índices y `fk_transaction_rental` ya existen en `clinical_management` (issue #755). El esquema
versionado y la RPi quedan alineados en objetos; el resto de este documento es histórico.

## Divergencias de definición (histórico)

Medidas contra el `01-schema.sql` anterior a esta consolidación:

| Objeto | Producción | Repo anterior |
|---|---|---|
| `proc_apply_price_increase` | `f26aec7f…` | `db950129…` |
| `sp_get_free_slots` | `3e3a12d2…` | distinto |
| `cash_box_balancings` | 11 columnas, diseño nuevo (`institution_id`, `balance_date`, `total_expected`, `total_counted`, `difference`, `notes`, `closed_by_user_id`, `status`, `created_at`, `updated_at`) | 8 columnas, diseño viejo (`doctor_id`, `balancing_date`, `theoretical_balance`, `physical_balance`) |
| `doctors.pending_response_template` | existe | no existía |
| `prescription_items.daily_intake` | tipo/default distinto | — |
| `sp_get_daily_schedule` | existe | no existía |

Todas quedaron resueltas en el nuevo `db/schema/01-schema.sql`, generado desde `clinical_merged`.
Verificado: las 16 rutinas de producción tienen exactamente el mismo `MD5(routine_definition)`
que en `clinical_merged`.

## Objetos que solo existían en el repo anterior

- Índices de `patients`: `idx_patients_dni`, `idx_patients_full_name`, `idx_patients_phone`,
  `idx_patients_search` (FULLTEXT) y el duplicado `ft_idx_patient_search`.
- Índices de `transactions`: `idx_finance_reconcile`, `idx_patient_debt`,
  `idx_transactions_appointment_status_withdrawal`, `idx_transactions_request_status_amount`.
- FK `fk_cb_doctor`, **inaplicable**: `cash_box_balancings.doctor_id` no existe en producción.

El nuevo esquema **no** incluye `ft_idx_patient_search` (duplicado) ni `fk_cb_doctor` (columna
inexistente). Los 8 índices restantes sí, porque son los que faltan aplicar en producción.

## Cómo volver a medir el drift

```bash
# Conteo en producción (solo lectura)
ssh cima-rpi 'PW=$(docker exec secretary-legacy-db printenv MYSQL_ROOT_PASSWORD); \
  docker exec secretary-legacy-db mariadb -uroot -p"$PW" -N -e "
    SELECT COUNT(*) FROM information_schema.tables
     WHERE table_schema=\"clinical_management\" AND table_type=\"BASE TABLE\";
    SELECT COUNT(*) FROM information_schema.triggers
     WHERE trigger_schema=\"clinical_management\";"'

# Diff de índices entre producción y la base fusionada de auditoría
docker exec cimadb-audit mariadb -uroot -e "
  SELECT m.table_name, m.index_name
  FROM (SELECT DISTINCT table_name, index_name FROM information_schema.statistics
         WHERE table_schema='clinical_merged' AND index_name!='PRIMARY') m
  LEFT JOIN (SELECT DISTINCT table_name, index_name FROM information_schema.statistics
             WHERE table_schema='clinical_prod' AND index_name!='PRIMARY') p
    USING (table_name, index_name)
  WHERE p.index_name IS NULL;"
```

## Regla de propiedad

La fuente de verdad es el repo → RPi, **nunca al revés**. Cualquier cambio aplicado a mano en la
RPi debe bajar como migración en `db/migrations/` y regenerarse el esquema versionado.
