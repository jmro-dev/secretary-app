#!/usr/bin/env bash
# Corre EN LA RPi, invocado por .github/workflows/deploy-legacy.yml con `bash -s`.
# La action antepone: GHCR_TOKEN, GHCR_USER, TAG (sha) y REMOTE_DIR.
# Recrea solo legacy-server y legacy-client; la base (legacy-db) no se toca.
# Si el healthcheck falla, vuelve a las imágenes que estaban corriendo antes.
set -euo pipefail

: "${GHCR_TOKEN:?}" "${GHCR_USER:?}" "${TAG:?}" "${REMOTE_DIR:?}"
PREFIX="ghcr.io/jmro-dev/secretary-legacy"
SERVICES=(legacy-server legacy-client)

cd "$REMOTE_DIR"
[ -f .env ] || { echo "❌ Falta $REMOTE_DIR/.env (claves). No se cambió nada."; exit 1; }
[ -f docker-compose.yml.new ] || { echo "❌ No llegó docker-compose.yml.new. No se cambió nada."; exit 1; }

echo "▶ Validando compose"
LEGACY_TAG="$TAG" docker compose -f docker-compose.yml.new config -q

# Certificados ARCA: hasta ahora vivían dentro de la imagen. La primera vez se copian del contenedor
# que está corriendo a ./data/certs, que pasa a montarse como volumen.
mkdir -p data/certs
if [ -z "$(ls -A data/certs 2>/dev/null)" ] && docker inspect secretary-legacy-server >/dev/null 2>&1; then
  echo "▶ Copiando certificados del contenedor actual a data/certs"
  docker cp secretary-legacy-server:/app/certs/. data/certs/
  ls -R data/certs | head -20
fi

echo "▶ Guardando las imágenes actuales para poder volver atrás"
for c in server client; do
  prev=$(docker inspect -f '{{.Image}}' "secretary-legacy-$c" 2>/dev/null || true)
  if [ -n "$prev" ]; then
    docker tag "$prev" "$PREFIX-$c:rollback"
  fi
done
[ -f docker-compose.yml ] && cp docker-compose.yml docker-compose.yml.prev

echo "▶ Descargando imágenes $TAG"
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
LEGACY_TAG="$TAG" docker compose -f docker-compose.yml.new pull "${SERVICES[@]}"
docker logout ghcr.io >/dev/null 2>&1 || true

mv docker-compose.yml.new docker-compose.yml

echo "▶ Recreando ${SERVICES[*]}"
LEGACY_TAG="$TAG" docker compose up -d --no-deps --no-build "${SERVICES[@]}"

check() {
  curl -fsS -o /dev/null http://127.0.0.1:5002/api/health &&
  curl -fsS -o /dev/null http://127.0.0.1:8081/ &&
  curl -fsS -o /dev/null http://127.0.0.1:8081/api/health
}

echo "▶ Healthcheck (servidor, cliente y proxy /api del cliente)"
for i in $(seq 1 40); do
  if check; then
    echo "✅ Legacy desplegado: $TAG"
    docker image prune -f >/dev/null
    if [ -d server ] || [ -d client ]; then
      echo "ℹ️  Quedan las carpetas de código viejas (server/, client/) en $REMOTE_DIR. Ya no se usan: borrarlas a mano."
    fi
    exit 0
  fi
  sleep 3
done

echo "❌ Healthcheck falló. Logs del servidor:"
docker logs --tail 80 secretary-legacy-server || true
echo "↩ Volviendo a las imágenes anteriores"
if docker image inspect "$PREFIX-server:rollback" >/dev/null 2>&1; then
  LEGACY_TAG=rollback docker compose up -d --no-deps --no-build "${SERVICES[@]}"
  sleep 10
  check && echo "↩ Rollback OK: corre la versión anterior" || echo "⚠️  El rollback tampoco pasa el healthcheck: revisar a mano"
else
  echo "⚠️  No había imágenes anteriores para volver"
fi
exit 1
