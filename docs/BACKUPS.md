# Respaldos de la base de producción

La base `clinical_management` vive en el contenedor `secretary-legacy-db` de la RPi de producción.
El respaldo diario corre **en la RPi** y se cifra con la clave pública GPG de operaciones: la
clave privada nunca se copia al servidor.

## Qué corre y cuándo

| Dato | Valor |
|---|---|
| Script | `/home/cima/bin/backup-secretary-db.sh` (copia versionada: `infra/scripts/backup-secretary-db.sh`) |
| Cron | usuario `cima`, `0 7 * * *` hora de la RPi (`America/Argentina/Buenos_Aires`) |
| Destino | `/home/cima/backups/daily/clinical_management-<fecha>-<hora>.sql.gz.gpg` |
| Log | `/home/cima/backups/backup.log` (se recorta a 300 líneas) |
| Retención | 7 días (`find -mtime +7 -delete`) |
| Clave pública | `backup@cimasalud.local` en `~cima/.gnupg` |

El dump usa `mariadb-dump --single-transaction --quick --routines --triggers --events`, verifica
`gzip -t` y el cierre `-- Dump completed` **antes** de cifrar, y descarta el archivo si la
verificación falla.

## Claves

- Clave privada y passphrase: solo en la máquina de operaciones:
  - `~/.config/secretary-app/gnupg/` (GPG home dedicado, `700`)
  - `~/.config/secretary-app/backup-gpg.pass` (`600`)
- **Respaldar la passphrase y la clave privada fuera de la RPi** (gestor de contraseñas o medio
  offline). Sin ellas los dumps no se pueden recuperar.
- Rotar la clave: generar un par nuevo, importar solo la pública en la RPi y conservar la privada
  anterior hasta que expiren los respaldos viejos.

## Restore de prueba (mensual)

El drill corre en la máquina de operaciones, baja el último respaldo, lo descifra, lo restaura en
el contenedor de auditoría `cimadb-audit` como `clinical_restore_drill` y compara los conteos de
`patients`, `appointments` y `transactions` contra producción:

```bash
infra/scripts/restore-drill.sh
# o un respaldo puntual
infra/scripts/restore-drill.sh clinical_management-2026-12-05-1446.sql.gz.gpg
```

Criterio de aceptación: 46 tablas, 9 vistas, 14 procedimientos, 2 funciones y conteos idénticos a
producción. Un fallo del script es un incidente: revisar `backup.log` y el cron.

## Restaurar producción (emergencia)

```bash
# 1) bajar y descifrar el respaldo elegido
scp cima-rpi:/home/cima/backups/daily/<archivo>.gpg /tmp/
gpg --decrypt /tmp/<archivo>.gpg | gunzip -c > /tmp/restore.sql

# 2) restaurar SOBRE la base viva (detener antes los servicios que escriben)
ssh cima-rpi 'docker exec -i secretary-legacy-db mariadb -uroot -p"$PW" clinical_management' \
  < /tmp/restore.sql
```

La restauración real requiere aprobación humana y ventana de mantenimiento (issue #754/#755).
