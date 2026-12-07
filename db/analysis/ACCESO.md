# Acceso a la base de datos

> No versionar credenciales sensibles. Este archivo documenta el procedimiento de acceso.

## Acceso por SSH

### Servidor (alias de `~/.ssh/config`)
```bash
ssh cima-rpi-public   # acceso público
ssh cima-rpi          # vía Tailscale
```

Nota: `cima-rpi-docker-db` NO resuelve desde fuera del servidor. Usa los alias de arriba.

## MariaDB

### Conectar a contenedor local (audit)

El contenedor local se llama `cimadb-audit`:

```bash
docker exec -it cimadb-audit bash
# o directamente:
docker exec -it cimadb-audit mariadb -u root -p clinical_management
```

### Bases disponibles en contenedor local

```bash
docker exec cimadb-audit mariadb -u root -p -e "SHOW DATABASES;"
```

Las bases disponibles son:
- `clinical_management` - Base principal (usar esta)
- `clinical_fix` - Base con correcciones
- `clinical_schema` - Solo schema

### Conectar a la base de producción (RPi)

La base de **producción** es el contenedor `secretary-legacy-db` (mariadb:10.6), base `clinical_management`. La usan `secretary-server-prod` y `secretary-legacy-server`. Datos en `/home/cima/server/secretary-legacy/data/database`.

Otros contenedores de base en la RPi:
- `secretary-db-dev` → base `test_clinical` (desarrollo, **no** es producción).

No existe ningún contenedor `cimadb`.

```bash
ssh -t cima-rpi-public 'docker exec -it secretary-legacy-db mariadb -u root -p clinical_management'
```

### Credenciales

**Local** (contenedor audit):
- Usuario: `root`
- Contraseña: la del env var `MARIADB_ROOT_PASSWORD` del contenedor (`docker inspect cimadb-audit`)

**Remoto** (RPi):
- Usuario: `root`
- Contraseña: la tiene el responsable del servidor (está en el `.env` del stack legacy). No escribirla en el repo ni en chats.

## Scripts de auditoría

### Ejecutar localmente

```bash
# Desde el directorio del proyecto
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/01-conteos.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/02-integridad.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/03-integridad-resto.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/04-estructura.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/05-detalles.sql
docker exec cimadb-audit mariadb -u root -p clinical_management < db/analysis/queries/06-detalles-slots.sql
```

### Ejecutar contra producción (RPi)

```bash
# Desde el repo, en tu máquina. Pide la contraseña root de MariaDB.
bash "Claude outputs/run_audit_queries.sh"

# O una query suelta (interactiva):
ssh -t cima-rpi-public 'docker exec -it secretary-legacy-db mariadb -u root -p clinical_management'
```

### Alternativa: ejecutar desde tu máquina local

```bash
# Si tienes acceso directo a la base (puerto 3306 expuesto)
mariadb -h <host> -P 3306 -u root -p clinical_management < db/analysis/queries/01-conteos.sql
```

## Estado de auditoría

> Las queries 01–02 se corrieron el 2026-12-06 contra la **copia local `cimadb-audit`**, no contra producción. La copia no tenía triggers. Los hallazgos de datos quedan pendientes de reconfirmar en `secretary-legacy-db`.

| Hallazgo | Resultado |
|---|---|
| Conteos de filas | ✅ 46 tablas (3350 pacientes / 2089 citas / 2134 transacciones, igual a producción) |
| Integridad referencial | ⚠️ 67 citas sin paciente o sin doctor (copia local, reconfirmar) |
| Datos de pacientes | ℹ️ 3192 sin DNI (95%): esperable, se completa a mano al contactar al paciente |
| Duplicados DNI | ⚠️ 3 grupos (copia local, reconfirmar) |
| Triggers instalados | ✅ 4 de 4 en producción (verificado 2026-12-07) |
| `fk_transaction_rental` e índices de la migración 36 | ✅ Instalados en producción |
| Tabla sin PK | ⚠️ `deleted_appointments` |

## Pasos siguientes para completar auditoría

1. ✅ Ejecutar scripts de conteo (copia local)
2. ✅ Verificar triggers, FK e índices de la migración 36 en producción
3. Re-correr 01–06 contra producción con `run_audit_queries.sh`
4. Crear migración para PK en `deleted_appointments`

---

⚠️  **Importante**: Los dumps y backups **no se versionan**, contienen PII.

## Resumen de hallazgos

### Alta prioridad (pendiente reconfirmar en producción)
- **67 citas huérfanas** - separar sin paciente / sin doctor

### Media prioridad
- **3 DNIs duplicados** - conflicto de identidad
- **Tabla `deleted_appointments` sin PK** - riesgo de duplicados

### Baja prioridad
- Colaciones mixtas (6 tablas con unicode_ci)
