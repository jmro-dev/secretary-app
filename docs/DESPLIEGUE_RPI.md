# Despliegue en Raspberry Pi

## Stack v2 activo

El workflow de `development` despliega el stack v2 de la Raspberry Pi mediante `infra/compose/docker-compose.yml` y `infra/compose/docker-compose.rpi.yml`. El override conecta `server` al contenedor existente `secretary-legacy-db` por la red externa `proxy-network` y selecciona `clinical_management`.

El servicio `db` de desarrollo queda bajo el perfil `standalone-db`; el servidor no depende de esa base durante el despliegue en la Raspberry. `DB_USER` y `DB_PASSWORD` se siguen leyendo del `.env` existente, sin crear ni cambiar cuentas o contraseñas. La base compartida conserva su esquema y datos; este cambio no ejecuta migraciones.

`ENABLE_BACKGROUND_JOBS=false` evita que v2 procese los mismos trabajos programados y la cola de sincronización que legacy. La aplicación conserva sus listeners para eventos de solicitudes que procesa directamente.

## Verificación después del despliegue

Antes de considerar resuelto el cambio, comprobar en la Raspberry, con consultas de solo lectura, que `server` resuelve `secretary-legacy-db`, usa `clinical_management` y puede ejecutar `SELECT 1`. Confirmar también el healthcheck HTTP del backend v2. No ejecutar migraciones ni modificar cuentas o datos durante esta verificación.

## Stack operativo en `/home/cima/secretary-app`

Los contenedores del proyecto `secretary-app` se crearon desde estos archivos, no desde el checkout del repo:

| Archivo | Servicios |
|---|---|
| `docker-compose.dev.yml` | `server-dev`, `client-dev`, `db-dev` |
| `docker-compose.prod.yml` + `docker-compose.prod.rpi.yml` | `server-prod`, `client-prod`, `ai-service-prod`, `whatsapp-bridge`, `dozzle` |

Reconstruidos desde `docker inspect` el 2026-12-05. Variables en `.env` (comunes) y `.env.<servicio>` (específicas), todas con permisos `600` y fuera de git. Los binds que antes no existían ya están creados:

```
data/ai_data
data/dev_db
whatsapp-bridge-go/data
server/01-schema.sql
```

Validación: `docker compose -f docker-compose.dev.yml config -q` y
`docker compose -f docker-compose.prod.yml -f docker-compose.prod.rpi.yml config -q`.

⚠️ **Ambos stacks comparten el proyecto Compose `secretary-app`.** `docker compose down` con cualquiera de los dos archivos afecta al proyecto completo; no ejecutarlo sin ventana de mantenimiento.

Respaldo cifrado del `.env`, los compose y la configuración de Nginx Proxy Manager (fuera del repo y de la RPi):
`~/.local/share/secretary-app/rpi-stack-<fecha>.tar.gz.gpg` en la máquina de operaciones.

## Acceso SSH

- Solo clave pública: `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin no`
  (`/etc/ssh/sshd_config.d/60-hardening.conf`, aplicado 2026-12-05).
- sshd escucha en `2222`; el router publica `2223`.
- fail2ban (jail `sshd`) ignora `127.0.0.0/8`, `::1`, `192.168.0.0/24` y `100.64.0.0/10` (Tailscale).
- Respaldo previo de la configuración en la RPi: `/home/cima/backups/config-2026-12-05/`.
- Para revertir: borrar el drop-in y `systemctl reload ssh`.
