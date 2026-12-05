#!/usr/bin/env bash
# Respaldo diario cifrado de clinical_management (RPi de producción).
# Cifrado asimétrico: la clave pública vive en la RPi; la privada, fuera de ella.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

CONTAINER=secretary-legacy-db
DB=clinical_management
RECIPIENT=backup@cimasalud.local
BACKUP_DIR=/home/cima/backups/daily
LOG=/home/cima/backups/backup.log
RETENTION_DAYS=7
TZ_DATE=$(TZ=America/Argentina/Buenos_Aires date +%Y-%m-%d)
STAMP="${TZ_DATE}-$(TZ=America/Argentina/Buenos_Aires date +%H%M)"
OUT="$BACKUP_DIR/${DB}-${STAMP}.sql.gz.gpg"

mkdir -p "$BACKUP_DIR"
umask 077

log() { printf '%s %s\n' "$(date -Is)" "$*" >>"$LOG"; }

trap 'log "ERROR line $LINENO"; rm -f "$OUT"' ERR

PW=$(docker exec "$CONTAINER" printenv MYSQL_ROOT_PASSWORD)
PLAIN="$OUT.tmp.gz"
docker exec "$CONTAINER" mariadb-dump -uroot -p"$PW" \
  --single-transaction --quick --routines --triggers --events \
  --default-character-set=utf8mb4 "$DB" \
  | gzip -9 >"$PLAIN"

# Verificar el dump antes de cifrar: gzip íntegro y cierre de mariadb-dump presente.
gzip -t "$PLAIN"
if ! gunzip -c "$PLAIN" | tail -n 1 | grep -q '^-- Dump completed'; then
  log "ERROR dump incompleto"
  rm -f "$PLAIN" "$OUT"
  exit 1
fi

gpg --batch --yes --trust-model always --compress-algo none \
  --encrypt --recipient "$RECIPIENT" --output "$OUT" "$PLAIN"
shred -u "$PLAIN"

# El archivo debe contener un paquete de clave pública (no se descifra acá).
if ! { gpg --batch --list-packets "$OUT" 2>&1 || true; } | grep -q ':pubkey enc packet'; then
  log "ERROR paquete OpenPGP inválido"
  rm -f "$OUT"
  exit 1
fi

SIZE=$(stat -c %s "$OUT")
log "OK $SIZE $OUT"

# Retención: solo los respaldos del directorio diario.
find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB}-*.sql.gz.gpg" -mtime +"$RETENTION_DAYS" -print -delete >>"$LOG"

# Log acotado.
if [ "$(wc -l <"$LOG")" -gt 500 ]; then
  tail -n 300 "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
