# Contratos compartidos

Fuente de verdad de los contratos entre clientes (`apps/web`, `apps/mobile`, `apps/desk`) y servicios (`services/api`, `services/ai`).

## Estado actual

- **Contrato formal:** `docs/specs/openapi.yaml` — 5 endpoints de precios (`/finances/prices/*` y `/finances/bookings/due-price-notices`).
- **Tipos generados:** `src/api.ts`, generados desde ese contrato con `openapi-typescript`.
- **Contrato de escritorio:** `openapi/desk.yaml` (antes en `apps/desk/openapi.yaml`), todavía limitado a `GET /health`.

## Uso

```bash
# regenerar tipos después de tocar docs/specs/openapi.yaml
pnpm --filter @secretary/contracts generate

# consumir tipos desde un paquete del workspace
import type { Schemas } from '@secretary/contracts'
```

El paquete es `private` y no se publica: se resuelve por workspace (`packages/*` en `pnpm-workspace.yaml`).

## Estructura

```
packages/contracts/
  openapi/desk.yaml   # contrato de la app de escritorio (Tauri)
  src/api.ts          # tipos generados desde docs/specs/openapi.yaml
  src/index.ts        # re-export público
```

Un contrato nuevo se agrega en `openapi/` y se genera su `src/<nombre>.ts`; nunca se mantienen dos copias del mismo contrato.

## Próximo paso

1. Documentar el resto del API de `services/api` en `docs/specs/openapi.yaml`.
2. ~~Generar tipos en CI~~ → hecho en `.github/workflows/contracts.yml`.
3. Generar tipos también para `openapi/desk.yaml` cuando el contrato crezca.
4. Validar requests/responses contra el contrato en tests de integración.

Mientras tanto **no** se debe crear un segundo contrato divergente.
