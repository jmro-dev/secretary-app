# Contratos compartidos

Fuente de verdad de los contratos entre clientes (`apps/web`, `apps/mobile`, `apps/desk`) y servicios (`services/api`, `services/ai`).

## Estado actual

- **Contrato principal (`services/api`):** `openapi/api.yaml` (antes en `docs/specs/openapi.yaml`) — 5 endpoints de precios (`/finances/prices/*` y `/finances/bookings/due-price-notices`).
- **Tipos generados:** `src/api.ts`, generados desde `openapi/api.yaml` con `openapi-typescript`.
- **Contrato de IA (`services/ai`):** `openapi/ai.yaml` (antes en `services/ai/openapi.yaml`).
- **Contrato de escritorio (`apps/desk`):** `openapi/desk.yaml` (antes en `apps/desk/openapi.yaml`), todavía limitado a `GET /health`.

## Uso

```bash
# regenerar tipos después de tocar openapi/api.yaml
pnpm --filter @secretary/contracts generate

# consumir tipos desde un paquete del workspace
import type { Schemas } from '@secretary/contracts'
```

El paquete es `private` y no se publica: se resuelve por workspace (`packages/*` en `pnpm-workspace.yaml`).

## Estructura

```
packages/contracts/
  openapi/api.yaml    # contrato principal de services/api
  openapi/ai.yaml     # contrato del microservicio de IA (services/ai)
  openapi/desk.yaml   # contrato de la app de escritorio (Tauri)
  src/api.ts          # tipos generados desde openapi/api.yaml
  src/index.ts        # re-export público
```

Un contrato nuevo se agrega en `openapi/` y se genera su `src/<nombre>.ts`; nunca se mantienen dos copias del mismo contrato.

## Próximo paso

1. Rediseñar/completar el resto del API de `services/api` en `openapi/api.yaml`.
2. ~~Generar tipos en CI~~ → hecho en `.github/workflows/contracts.yml`.
3. Generar tipos también para `openapi/desk.yaml` cuando el contrato crezca.
4. Validar requests/responses contra el contrato en tests de integración.

Mientras tanto **no** se debe crear un segundo contrato divergente.
