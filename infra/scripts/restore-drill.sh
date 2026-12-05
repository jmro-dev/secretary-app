#!/usr/bin/env bash
# Restore de prueba de un respaldo cifrado de producción.
# Corre en la máquina de operaciones: la clave privada GPG nunca vive en la RPi.
#
# Uso:
#   infra/scripts/restore-drill.sh            # último respaldo
#   infra/scripts/restore-drill.sh <archivo>  # uno puntual (ruta remota o local)
#
# Requisitos: ssh con alias `cima-rpi`, docker con el contenedor `cimadb-audit`,
# GNUPGHOME y passphrase de la clave de respaldos.
set -euo pipefail

REMOTE=${REMOTE:-cima-rpi}
REMOTE_DIR=${REMOTE_DIR:-/home/cima/backups/daily}
CONTAINER=${CONTAINER:-cimadb-audit}
DB=${DB:-clinical_restore_drill}
GNUPGHOME=${GNUPGHOME:-$HOME/.config/secretary-app/gnupg}
PASSPHRASE_FILE=${PASSPHRASE_FILE:-$HOME/.config/secretary-app/backup-gpg.pass}
export GNUPGHOME

log() { printf '%s %s\n' "$(date -Is)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

[ -f "$PASSPHRASE_FILE" ] || die "falta $PASSPHRASE_FILE"

if [ $# -ge 1 ]; then
  SRC=$1
  case $SRC in /*) REMOTE_FILE=$SRC ;; *) REMOTE_FILE="$REMOTE_DIR/$SRC" ;; esac
else
  REMOTE_FILE=$(ssh -o BatchMode=yes "$REMOTE" "ls -1t $REMOTE_DIR/clinical_management-*.sql.gz.gpg | head -1")
  [ -n "$REMOTE_FILE" ] || die "no hay respaldos en $REMOTE:$REMOTE_DIR"
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
LOCAL_FILE=$TMP/backup.sql.gz
log "bajando $REMOTE:$REMOTE_FILE"
scp -q -o BatchMode=yes "$REMOTE:$REMOTE_FILE" "$LOCAL_FILE"

gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" \
  --decrypt "$LOCAL_FILE" 2>/dev/null | gunzip -c >"$TMP/backup.sql"
tail -n 1 "$TMP/backup.sql" | grep -q '^-- Dump completed' || die "el dump está truncado"

log "restaurando en $CONTAINER:$DB"
docker exec "$CONTAINER" mariadb -uroot -e \
  "DROP DATABASE IF EXISTS \`$DB\`; CREATE DATABASE \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
docker exec -i "$CONTAINER" mariadb -uroot "$DB" <"$TMP/backup.sql"

read -r TABLES VIEWS PROCS FUNCS TRIGGERS < <(docker exec "$CONTAINER" mariadb -uroot -N -e "
  SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_type='BASE TABLE'),
    (SELECT COUNT(*) FROM information_schema.views WHERE table_schema='$DB'),
    (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='$DB' AND routine_type='PROCEDURE'),
    (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='$DB' AND routine_type='FUNCTION'),
    (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='$DB');")

log "objetos restaurados: $TABLES tablas, $VIEWS vistas, $PROCS procs, $FUNCS funciones, $TRIGGERS triggers"
[ "$TABLES" -eq 46 ] || die "se esperaban 46 tablas"
[ "$VIEWS" -eq 9 ] || die "se esperaban 9 vistas"
[ "$PROCS" -eq 14 ] || die "se esperaban 14 procedimientos"

read -r R_PAT R_APP R_TX < <(docker exec "$CONTAINER" mariadb -uroot -N -e "
  SELECT (SELECT COUNT(*) FROM \`$DB\`.patients),
         (SELECT COUNT(*) FROM \`$DB\`.appointments),
         (SELECT COUNT(*) FROM \`$DB\`.transactions);")

PW=$(ssh -o BatchMode=yes "$REMOTE" 'docker exec secretary-legacy-db printenv MYSQL_ROOT_PASSWORD')
read -r P_PAT P_APP P_TX < <(ssh -o BatchMode=yes "$REMOTE" \
  "docker exec -e MYSQL_PWD='$PW' secretary-legacy-db mariadb -uroot -N -e \"
   SELECT (SELECT COUNT(*) FROM clinical_management.patients),
          (SELECT COUNT(*) FROM clinical_management.appointments),
          (SELECT COUNT(*) FROM clinical_management.transactions);\"")

log "filas restauradas: patients=$R_PAT appointments=$R_APP transactions=$R_TX"
log "filas en producción: patients=$P_PAT appointments=$P_APP transactions=$P_TX"
[ "$R_PAT" = "$P_PAT" ] || die "patients difiere"
[ "$R_APP" = "$P_APP" ] || die "appointments difiere"
[ "$R_TX" = "$P_TX" ] || die "transactions difiere"

log "OK restore drill"
