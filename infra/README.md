# Infraestructura

## Compose

Los archivos viven en `infra/compose/` y **siempre** se invocan desde la raíz del repo con
`--project-directory .`, para conservar el *project name*, las rutas relativas y la carga de `.env`:

```bash
# desarrollo (RPi)
docker compose --project-directory . \
  -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.rpi.yml up -d

# producción
docker compose --project-directory . \
  -f infra/compose/docker-compose.prod.yml -f infra/compose/docker-compose.prod.rpi.yml up -d
```

Ambos stacks declaran `name: secretary-app` explícitamente; sin eso, Compose derivaría el nombre
del directorio (`compose`) y dejaría huérfanos los contenedores existentes.

Riesgo residual: `--project-directory .` es obligatorio. Un `docker compose -f infra/compose/...`
ejecutado desde `infra/compose/` resuelve los volúmenes relativos a esa carpeta y crearía carpetas
vacías. Los workflows y `scripts/setup.sh` ya lo incluyen.

### Migración desde la raíz

Se validó comparando `docker compose config` antes y después: la salida es idéntica para dev y prod
(mismos servicios, redes, volúmenes y project name).

## Deploy

- `main` = producción.
- `development` = stack de desarrollo en la RPi (auto-deploy en cada push).
- El desacople del deploy (tags + aprobación) es el siguiente paso de esta fase.

## Workspace pnpm

`pnpm-workspace.yaml` agrupa solo los paquetes que comparten dependencias y lockfile raíz:

| Paquete | Nombre | En workspace |
|---|---|---|
| `apps/web` | `@secretary/web` | sí |
| `services/api` | `@secretary/api` | sí |
| `packages/*` | `@secretary/contracts` | sí |
| `apps/mobile` | `mobile` | **no** — Expo con `package-lock.json` propio |
| `apps/desk` | `cimasalud-desk` | **no** — Tauri con `package-lock.json` propio |
| `services/ai` | `edi3-ai-production` | **no** — se despliega aparte, `pnpm-lock.yaml` propio |
| `services/whatsapp-bridge` | — | **no** — Go, sin `package.json` |

Los Dockerfiles de `apps/web` y `services/api` instalan con `npm` dentro de la imagen
(`COPY package*.json`), así que el workspace pnpm es solo para desarrollo local.
Incluir los paquetes excluidos mezclaría lockfiles y cambiaría el hoisting de sus builds.

