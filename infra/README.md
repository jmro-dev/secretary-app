# Infraestructura

## Estado actual

Los archivos `docker-compose*.yml` siguen **en la raíz del repo** de forma temporal.

Motivo: moverlos a `infra/compose/` cambia el *project name* de Compose, la resolución de rutas relativas y la carga automática de `.env`, lo que puede dejar huérfanos los contenedores/volúmenes que ya corren en la Raspberry (dev y prod).

## Mudanza pendiente (fase separada)

1. Mover los compose a `infra/compose/`.
2. Fijar `name: secretary-app` en el compose raíz para preservar el project name.
3. Ejecutar siempre con `--project-directory .` (y `--env-file .env` explícito) desde la raíz.
4. Actualizar `scripts/setup.sh`, workflows y `docs/DESPLIEGUE_RPI.md`.
5. Validar con `docker compose config` antes de tocar la RPi.

## Deploy

- `main` = producción.
- `development` = stack de desarrollo en la RPi (auto-deploy en cada push).
- El desacople del deploy (tags + aprobación) es el siguiente paso de esta fase.

## Workspace pnpm

`pnpm-workspace.yaml` agrupa solo los paquetes que comparten dependencias y lockfile raíz:

| Paquete | Nombre | En workspace |
|---|---|---|
| `apps/web` | `client` | sí |
| `services/api` | `server` | sí |
| `packages/*` | `@secretary/contracts` | sí |
| `apps/mobile` | `mobile` | **no** — Expo con `package-lock.json` propio |
| `apps/desk` | `cimasalud-desk` | **no** — Tauri con `package-lock.json` propio |
| `services/ai` | `edi3-ai-production` | **no** — se despliega aparte, `pnpm-lock.yaml` propio |
| `services/whatsapp-bridge` | — | **no** — Go, sin `package.json` |

Los Dockerfiles de `apps/web` y `services/api` instalan con `npm` dentro de la imagen
(`COPY package*.json`), así que el workspace pnpm es solo para desarrollo local.
Incluir los paquetes excluidos mezclaría lockfiles y cambiaría el hoisting de sus builds.

