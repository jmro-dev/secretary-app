#!/usr/bin/env node
/**
 * Verificación de solo lectura de la base de datos antes de desplegar.
 *
 * Se ejecuta dentro del contenedor `server` del stack de desarrollo:
 *   docker compose -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.rpi.yml \
 *     --project-directory . run --rm --no-deps --entrypoint node server scripts/check-db.js
 *
 * Falla si el endpoint no es el esperado o si no puede conectar.
 */
const mariadb = require('mariadb')

const EXPECTED_HOST = 'secretary-legacy-db'
const EXPECTED_DB = 'clinical_management'

async function main() {
  if (process.env.DB_HOST !== EXPECTED_HOST || process.env.DB_NAME !== EXPECTED_DB) {
    throw new Error(
      `Unexpected database endpoint: ${process.env.DB_HOST}/${process.env.DB_NAME}`
    )
  }

  const conn = await mariadb.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT) || 3306,
  })

  try {
    const rows = await conn.query('SELECT DATABASE() AS db, @@hostname AS host')
    console.log(`Read-only DB check passed: ${rows[0].db} on ${rows[0].host}`)
  } finally {
    await conn.end()
  }
}

main().catch((error) => {
  console.error(`Read-only DB check failed (${error.code || 'unknown'}): ${error.message}`)
  process.exit(1)
})
