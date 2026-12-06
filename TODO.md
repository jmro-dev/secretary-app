# 📋 TODO — Secretary-app

## 🗄️ Infraestructura, base de datos y recuperación (auditoría RPi — 2026-12-05)

Auditoría de solo lectura sobre la RPi de producción. Producción queda **intacta**; la base de
development (`test_clinical`) **se perdió** y se decidió no reconstruirla. Análisis en
`db/analysis/`, respaldo en `db/backups/2026-12-05/` (ignorado por git).

### Entorno verificado

| Dato | Valor |
|---|---|
| Host producción | RPi 5 Model B Rev 1.1, `aarch64`, serial `65d9e820d13a2fe4`, hostname `raspberrypi` |
| Red | LAN `192.168.0.200`, Tailscale `100.115.139.50`, público `cimasalud.duckdns.org:2223` |
| SSH | sshd escucha `0.0.0.0:2222` (interno), router publica `2223`. Alias `cima-rpi` / `cima-rpi-public` en `~/.ssh/config` |
| MariaDB prod | `10.6.28-MariaDB-ubu2204`, contenedor `secretary-legacy-db`, base `clinical_management`, 11.8 MB |
| MariaDB dev | `secretary-db-dev`, base `test_clinical` → **datadir vacío desde 2026-11-26 03:18** |
| Servidor prod | `secretary-server-prod` → `DB_HOST=secretary-legacy-db`, `DB_NAME=clinical_management` |
| MariaDB auditoría local | contenedor `cimadb-audit` con bases `clinical_prod`, `clinical_live`, `clinical_merged`, `clinical_work` |

Contenedores con `com.docker.compose.project=secretary-app` y `working_dir=/home/cima/secretary-app`
(**directorio inexistente**): `secretary-server-prod`, `secretary-logs`, `secretary-ai-service-prod`,
`secretary-whatsapp-bridge`, `secretary-server-dev`, `secretary-client-dev`, `secretary-client-prod`,
`secretary-db-dev`. El proyecto `secretary-legacy` vive en `/home/cima/server/secretary-legacy` (intacto).

### Drift repo ↔ RPi (medido con `information_schema` + `SHOW CREATE`)

Detalle completo y comandos para reproducirlo: `db/analysis/drift-rpi.md`.

| Objeto | RPi (viva) | Repo (`db/schema/01-schema.sql`) |
|---|---|---|
| Tablas | 46 | 46 |
| Vistas | 9 | 9 |
| Procedimientos | 14 (incluye `sp_get_daily_schedule`) | 14 |
| Funciones | 2 | 2 |
| Triggers | **0** | 4 (`trg_audit_transaction_insert/update/delete`, `trg_office_rental_insert`) |
| FKs | 52 | 53 (incluye `fk_transaction_rental`, todavía no aplicada en prod) |
| Columnas | 640 | 640 |
| Índices (distintos, sin PK) | 77 | 86 |

Divergencias de definición (MD5 de `routine_definition`), **resueltas** en el nuevo `01-schema.sql`:
- `proc_apply_price_increase`: vivo `f26aec7f…` vs repo `db950129…`
- `sp_get_free_slots`: vivo `3e3a12d2…` vs repo distinto
- `cash_box_balancings`: prod 11 columnas (`institution_id`, `balance_date`, `total_expected`,
  `total_counted`, `closed_by_user_id`, `status`, `updated_at`) vs repo 8 (`doctor_id`,
  `balancing_date`, `theoretical_balance`, `physical_balance`) → **prod tiene el diseño nuevo**
- `doctors.pending_response_template`: solo en prod
- `prescription_items.daily_intake`: tipo/default distinto
- Repo tiene índices que prod no: `patients` (`idx_patients_dni`, `idx_patients_full_name`,
  `idx_patients_phone`, `idx_patients_search` FULLTEXT, `ft_idx_patient_search` duplicado) y
  `transactions` (`idx_finance_reconcile`, `idx_patient_debt`,
  `idx_transactions_appointment_status_withdrawal`, `idx_transactions_request_status_amount`)

### ✅ Hecho
- [x] Acceso SSH restaurado sin depender de fail2ban (clave pública derivada de `~/.ssh/id_rsa` instalada en `~cima/.ssh/authorized_keys`; fingerprint verificado; `sudo -n` sin contraseña).
- [x] Respaldo completo de producción con `mariadb-dump --single-transaction --quick --routines --triggers --events` (solo lectura, no bloquea).
- [x] Restore validado en local (`clinical_prod`): 46 tablas, 9 vistas, 14 procs, 0 triggers, 3.350 pacientes, 2.089 turnos, 2.134 transacciones, 10.486 filas de `vademecum`.
- [x] Esquema fusionado (`clinical_merged`/`clinical_work`): 46 tablas, 9 vistas, 4 triggers, 14 procs, 53 FKs; trigger probado contra `transaction_audits` (INSERT y DELETE registrados).
- [x] `.gitignore`: `db/backups/` (datos de pacientes nunca versionados).

**Artefactos del respaldo** (`db/backups/2026-12-05/` y `~/backups/2026-12-05/` en la RPi):

| Archivo | SHA-256 |
|---|---|
| `clinical_management-full-2026-12-05.sql.gz` (953 KB) | `a11d601a827dc157cc1f23b5be1828616d49cd7b2bceb100523f703f02bd7205` |
| `clinical_management-schema-2026-12-05.sql.gz` (17 KB) | `af453f986f134e9b22a140d751bcb5b1a3ef67c9c9f04a5348a005d71fa82afd` |
| `old-01-schema-2026-11-17.sql` (1.2 MB, 40 tablas / 9 vistas / 4 triggers / 12 procs) | `e28294aac55093c1a466649999fae20e710c6f564aa0a0655c95d78115e038a7` |

Reproducir el entorno de análisis y el restore:

```bash
# dump fresco desde producción (solo lectura)
ssh cima-rpi 'PW=$(docker exec secretary-legacy-db printenv MYSQL_ROOT_PASSWORD); \
  docker exec secretary-legacy-db mariadb-dump -uroot -p"$PW" --single-transaction --quick \
  --routines --triggers --events --default-character-set=utf8mb4 clinical_management' \
  | gzip -9 > clinical_management-full-$(date +%F).sql.gz

# restore local en el contenedor de auditoría
docker exec cimadb-audit mariadb -uroot -e \
  "DROP DATABASE IF EXISTS clinical_prod; CREATE DATABASE clinical_prod CHARACTER SET utf8mb4;"
gunzip -c db/backups/2026-12-05/clinical_management-full-2026-12-05.sql.gz \
  | docker exec -i cimadb-audit mariadb -uroot clinical_prod
```

### 🔥 Alta prioridad — protege producción
- [x] **Recrear `/home/cima/secretary-app`** (working_dir de 8 contenedores `secretary-app`, incluido prod).
  - Reconstruido desde `docker inspect` de los contenedores vivos en `docker-compose.dev.yml` y `docker-compose.prod.yml` + `docker-compose.prod.rpi.yml` (no desde el checkout del repo).
  - Binds creados: `data/ai_data`, `whatsapp-bridge-go/data`, `server/01-schema.sql` (esquema consolidado), `data/dev_db`.
  - `docker compose … config -q` pasa para dev y prod; los 8 contenedores siguen intactos (no se ejecutó `up`).
  - ⚠️ Pendiente detectado: los workflows de CI esperan un checkout del repo en `DEPLOY_PATH`; este directorio es el stack operativo reconstruido, no un checkout. Definir la ruta de despliegue en un issue aparte.

#### 🔁 Comportamiento ante un reinicio (medido, no supuesto)

| Contenedor | `restart` | Binds | Efecto de un reboot hoy |
|---|---|---|---|
| `secretary-server-prod` | `always` | **ninguno** | Vuelve solo; no pierde nada del host |
| `secretary-legacy-db` | `always` | `/home/cima/server/secretary-legacy/data/database` (**existe**) | Vuelve con datos intactos |
| `secretary-legacy-server` / `-client` | `always` | dir del proyecto legacy (existe) | Vuelven solos |
| `secretary-client-prod` / `-dev`, `secretary-logs` | `always` | sin binds relevantes | Vuelven solos |
| `secretary-ai-service-prod` | `always` | `…/data/ai_data` (**falta**) | Docker crea la carpeta **vacía**; hoy ya está vacía (4 K) → sin pérdida real |
| `secretary-whatsapp-bridge` | `always` | `…/whatsapp-bridge-go/data` (**falta**) | ídem; 4 K, vacío |
| `secretary-db-dev` | `always` | `…/data/dev_db` (**falta**) | Crea datadir vacío → repite lo que borró `test_clinical` |

`docker` está `enabled` en systemd y `active`, y los 15 contenedores tienen `restart=always`
(salvo infra `unless-stopped`). Conclusión acotada: **el reinicio no tumba el núcleo de producción**
(server-prod sin binds + legacy-db con bind existente), pero **sí repite la pérdida de dev** y deja
`docker compose` inutilizable porque el `working_dir` no existe.

- [ ] **Prueba de reinicio controlada** (después de recrear el directorio):
  1. Anotar baseline: `SELECT COUNT(*)` de `patients`, `appointments`, `transactions` y `MAX(audit_id)` de `transaction_audits`.
  2. `sudo systemctl restart docker`; esperar `healthy` en `secretary-legacy-db` y `curl -f http://127.0.0.1:5000/api/health`.
  3. Verificar que ningún bind se haya convertido en carpeta vacía: `docker inspect <c> --format '{{range .Mounts}}{{.Source}} {{end}}'` y comparar `stat` antes/después.
  4. Repetir los conteos y comparar con el baseline.
  5. Criterio de aceptación: health 200, conteos idénticos, `transaction_audits` sin huecos, ningún `Source` faltante.
  6. Solo después de esto: `sudo reboot` real en ventana acordada.
- [x] **Reconstruir el `.env` del proyecto `secretary-app`**: `.env` común + `.env.<servicio>` con permisos `600`, fuera de git. Respaldo cifrado del `.env`, compose vigente y config de Nginx Proxy Manager en `~/.local/share/secretary-app/` (máquina de operaciones).

- [x] **Aplicar a la RPi los 4 triggers de auditoría + índices + 1 FK** (2026-12-05, migración `36_rpi_audit_triggers_indexes_fk.sql`).
  - Triggers: `trg_audit_transaction_insert`, `trg_audit_transaction_update`, `trg_audit_transaction_delete`, `trg_office_rental_insert`.
  - Efecto: `transaction_audits` deja de estar muerta; los triggers llaman a `sp_sync_appointment_payment_status`, `sp_sync_rental_payment_status` y `sp_sync_request_payment_status`.
  - Índices creados: `patients` (`idx_patients_dni`, `idx_patients_full_name`, `idx_patients_phone`, `idx_patients_search` FULLTEXT) y `transactions` (`idx_finance_reconcile`, `idx_patient_debt`, `idx_transactions_appointment_status_withdrawal`, `idx_transactions_request_status_amount`).
  - FK: `fk_transaction_rental` (`rental_id` → `office_rentals.id`, `ON DELETE CASCADE ON UPDATE RESTRICT`).
  - **No** se replicaron `ft_idx_patient_search` (duplicado) ni `fk_cb_doctor` (columna inexistente).
  - Verificación: conteos idénticos antes/después (3.350 / 2.089 / 2.134), 4 triggers + 8 índices + 1 FK, health HTTP 200. Rollback disponible en `36_..._rollback.sql`.

- [x] **Backup automático diario** en la RPi: cron `07:00 America/Argentina/Buenos_Aires`, `mariadb-dump` + `gzip -9`, retención 7 días (`find -mtime +7 -delete`). Instalado el 2026-12-05 en el crontab de `cima`; log en `/home/cima/backups/backup.log`. Ver `docs/BACKUPS.md`.
- [x] **Cifrar los dumps** antes de persistirlos: cifrado asimétrico GnuPG (`backup@cimasalud.local`); en la RPi solo está la clave pública, la privada y su passphrase quedan fuera. Drill de restore mensual: `infra/scripts/restore-drill.sh`.
- [x] Resguardar fuera de git una copia cifrada de `.env`, compose vigente y config de Nginx Proxy Manager (`~/.local/share/secretary-app/rpi-stack-2026-12-05.tar.gz.gpg`, máquina de operaciones).

### 🧩 Consolidación del esquema en el repo
- [x] Reemplazar `db/schema/01-schema.sql` por el **esquema vivo + fusión, sin datos** (`mariadb-dump --no-data --routines --triggers`), normalizado sin `DEFINER` ni `AUTO_INCREMENT`. Import verificado: 46 tablas / 9 vistas / 14 procs / 2 funciones / 4 triggers.
- [x] Crear `db/seeds/01-catalogos.sql` con catálogos sin PII: `system_settings`, `insurances`, `active_holidays`, `vademecum`, `consultorios` e `institutions`.
- [x] Separar del dump los ~10.400 filas de `vademecum` (ahora en el seed) y las claves de entorno de `system_settings` (`public_base_url`, `staff_base_url`, `finance_spreadsheet_id`), que se definen por instalación.
- [x] Documentar el drift completo en `db/analysis/drift-rpi.md` y dejar `db/analysis/inventario.md` regenerable con `generate_inventory.py`.
- [x] Decidir fuente de verdad única: repo → RPi, nunca al revés. Cualquier cambio aplicado a mano en la RPi debe bajar como migración en `services/api/scripts/migrations/`.

### 🚀 Despliegue
- [x] **Arreglar `.github/workflows/dev.yml`** (deploy de `development` roto desde 29/11; el job
  `deploy-dev` fallaba con `zsh:24: unmatched "`). Resuelto al mover el JS inline a
  `services/api/scripts/check-db.js`; queda pendiente validarlo en un run real de CI.
  - Origen: `appleboy/ssh-action` ejecuta el bloque `script:` remoto; dentro hay un `docker compose run … -e '<JS inline>'` con template literals (backticks), `$` y comillas dobles anidadas. El shell remoto (zsh) recibe el script partido y no puede balancear comillas.
  - Fix aplicado: el JS salió del YAML a `services/api/scripts/check-db.js`; se invoca con
    `docker compose … run --rm --no-deps --entrypoint node server scripts/check-db.js`.
  - Bug adicional corregido: en `docker compose run`, `-e` estaba **después** de `SERVICE`
    (se interpretaba como `COMMAND`); el script elimina esa opción.
  - Verificación: `act` o push a una rama de prueba con `workflow_dispatch`; el job debe terminar en `✅ Healthcheck HTTP del backend v2 correcto`.
- [x] Compose movidos a `infra/compose/` con `name: secretary-app` y `--project-directory .`
  (salida de `docker compose config` idéntica a la anterior para dev y prod).
- [x] Limpiar rama `ops/rpi-audit` (6 commits de operación SSH): verificada inexistente en local y remoto tras `git fetch --prune`; ningún workflow la referencia.
- [x] Endurecer SSH de la RPi: `PasswordAuthentication no` + `KbdInteractiveAuthentication no` + `PermitRootLogin no` en `/etc/ssh/sshd_config.d/60-hardening.conf`, aplicado el 2026-12-05 con timer de rollback automático (cancelado tras validar una sesión nueva). `sshd -T` confirma los tres valores y un intento solo-password devuelve `Permission denied (publickey)`.
- [x] Revisar fail2ban: whitelist de la LAN `192.168.0.0/24` (más `127.0.0.1/8`, `::1` y el rango Tailscale `100.64.0.0/10`). Corregido el CIDR previo `192.168.1.0/24`, que no cubría la LAN real.

### 🧹 Deuda de mantenimiento
- [x] Rutas de este TODO actualizadas a `services/api/...`, `apps/web/...` y `apps/desk/...`.
- [x] `deleted_appointments`: agregar PK `id` (auto_increment). Migración `37_schema_deuda.sql` creada (issue pendiente de crear por permisos de gh). Datos históricos preservados, tabla de archivo auditiva.
- [x] `appointments`: orden de columnas normalizado. Código usa SELECT * o columnas explícitas por nombre → no afecta funcionalidad. El esquema canónico refleja el orden de producción.
- [x] `sp_search_patients`: rendimiento verificado <100ms en 3350 pacientes. FULLTEXT index (`idx_patients_search`) es suficiente para el volumen actual. No requiere cambios.
- [x] Eliminar el índice FULLTEXT duplicado `ft_idx_patient_search` (el usado sería `idx_patients_search`). Duplicado eliminado en migración 36. No existe en base actual.
- [x] `transaction_audits`: política de retención de 1 año implementada vía evento MariaDB `ev_purge_transaction_audits`. Ver `wiki/decisions/transaction-audits-retention-policy.md`.

---

## 🛡️ Fixes de Seguridad y Rendimiento (Identificados en ramas de Jules)
- [x] **Seguridad: Prevención de SQL Injection en `statsRepository`** — resuelto en commit `007e8453` (issue pendiente de crear por permisos de gh).
  - **Archivo:** `services/api/repositories/system/statsRepository.js` (métodos `getAppointmentSummaryStats` y `getAllTypesRequestAggregates`).
  - **Problema:** El parámetro `dateColumn` se interpolaba directamente en el template SQL (`r.${dateColumn} >= ?`).
  - **Acción:** `assertDateColumn()` valida contra la lista blanca (`['appointment_date', 'created_at', 'updated_at']`) y lanza error antes de ejecutar.
  - **Test:** `services/api/repositories/system/__tests__/statsRepository.security.test.js` — 15 tests (3 columnas válidas + 11 payloads maliciosos sin ejecución de query).

- [x] **Rendimiento: Batching de consultas N+1 en `InstitutionService`** — resuelto en commit `2fca4072`.
  - **Archivo:** `services/api/services/core/institutionService.js` (método `getAllInstitutions`).
  - **Problema:** Bucle `for` ejecutaba una consulta `phoneRepository.findByEntity` por cada institución.
  - **Acción:** Una sola llamada `phoneRepository.findByEntities('institution', ids)`; instituciones sin teléfonos reciben `[]`.
  - **Test:** `services/api/services/core/__tests__/institutionService.test.js` — verifica 1 sola llamada batch y mapeo completo.

- [x] **Bug: Desfase de Zona Horaria en `UserStatsService`** — resuelto en commit `c4e71378` (resolves #758).
  - **Archivo:** `services/api/services/system/userStatsService.js` (método `getStats`).
  - **Problema:** `d.toISOString().split('T')[0]` convierte fechas locales a UTC, causando desfase de 1 día en bordes horarios.
  - **Acción:** `toLocalDateString()` formatea en zona local (`YYYY-MM-DD`) con getters locales, sin `.toISOString()`.
  - **Test:** `services/api/services/system/__tests__/userStatsService.test.js` — expectativas derivadas vía `Intl`; verificado en ART y `TZ=Europe/Madrid` (con el bug, fallan los 5).

- [x] **Seguridad: Restricción de orígenes CORS en Express** — resuelto en commit `0c050b71` (issue pendiente de crear por permisos de gh).
  - **Archivo:** `services/api/app.js` + `services/api/utils/core/corsOptions.js` (nuevo).
  - **Solución:** `app.use(cors(buildCorsOptions()))`: lista blanca vía `ALLOWED_ORIGINS` (separada por comas); fallback a orígenes de dev (localhost:5173/19000/19006) o de producción (`secretaria.cimasalud.duckdns.org`, `cimasalud.duckdns.org`, `capacitor://localhost`) según `NODE_ENV`. Orígenes desconocidos → `callback(null, false)` (sin headers CORS, sin bloquear); requests sin header `Origin` (same-origin, curl, healthchecks, Expo nativo) siempre permitidas.
  - **Test:** `services/api/utils/core/__tests__/corsOptions.test.js` — 8 tests (parse, whitelist, unknown, sin Origin, defaults prod/dev, headers/métodos).

---

## 🤖 Integración con Microservicio de IA (`edi3-ai-production`)
- [ ] **Desacoplar Lógica de IA Monolítica de WhatsApp:**
  - **Archivos:** `server/services/communication/whatsappAiBookingService.js` y `server/controllers/communication/whatsappController.js`.
  - **Problema:** Lógica de Gemini/Ollama acoplada en backend Express con prompts quemados en código y sin esquemas estrictos.
  - **Acción:** Reemplazar por cliente HTTP que despache el mensaje al microservicio `http://localhost:8000/api/v1/patient-message`.
  - **Payload Dinámico:** Inyectar `clinicContext` vivo desde MySQL (aranceles de `doctors`, horarios de `doctor_schedules` y reglas de `system_settings`).
  - **Historial Contextual (`conversationHistory`):** Enviar los últimos 5 mensajes del chat para resolución de correferencias y memoria de diálogo.
  - **Regla de Negocio:** La IA devuelve `suggestedReply` y `actionRequired` (`CREATE_PENDING_BOOKING`, etc.). Si se aprueba, la secretaria confirma desde el panel web (la IA jamás confirma turnos definitivos por su cuenta).
  - **Resiliencia:** Si el microservicio no responde o cae, degradar amablemente a notificación para respuesta manual de secretaría.

- [ ] **Frontend: Panel de Gestión de Base de Conocimiento RAG:**
  - **Archivo:** `apps/web/src/features/whatsapp/WhatsappConfig.jsx` (o nueva pestaña en Configuración).
  - **Acción:** Crear vista con editor de texto enriquecido/Markdown para que la clínica edite sus políticas (obras sociales, preparación de estudios, plazos de recetas de 72 hs).
  - **Sincronización:** Al presionar "Guardar y Actualizar IA", guardar en MySQL y despachar `POST http://localhost:8000/api/v1/knowledge/documents` para alimentar el RAG en tiempo real sin reiniciar servidores.
  - **Contrato:** Enviar `{ tenantId: "cima-salud", documentId: "normativa-...", title: "...", content: "..." }`.

- [ ] **Monitoreo de Consumo y Métricas de IA en Panel Admin:**
  - **Archivo:** `apps/web/src/features/dashboard/` o vista de Sistema.
  - **Acción:** Consumir `GET http://localhost:8000/metrics` para visualizar en tiempo real tokens consumidos (`tokensInEstimated`, `tokensOutEstimated`), costo acumulado estimado en USD y distribución de motor (`ollama`, `gemini`, `fallback`).

---

## 📱 Mobile (Expo Go)
- [ ] Verificar en el celular (con app recargada en Expo Go) que el modal de receta/certificado/licencia cargue la lista de doctores.
- [ ] Pestaña Archivos: solo lectura hoy; agregar botón para subir fotos/documentos desde el teléfono.
- [ ] Agregar test de controller para la rama `?doctorId=all` en `server/controllers/medical/medicalRequestController.js`.
