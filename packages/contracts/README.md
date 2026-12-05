# Contratos compartidos

Fuente de verdad de los contratos entre clientes (`apps/web`, `apps/mobile`, `apps/desk`) y servicios (`services/api`, `services/ai`).

## Estado actual

- **Contrato formal:** `docs/specs/openapi.yaml` — 5 endpoints de precios (`/finances/prices/*` y `/finances/bookings/due-price-notices`).
- **Tipos generados:** `src/api.ts`, generados desde ese contrato con `openapi-typescript`.
- **Contrato de escritorio:** `apps/desk/openapi.yaml`, todavía limitado a `GET /health`; se integrará acá cuando se amplíe.

## Uso

```bash
# regenerar tipos después de tocar docs/specs/openapi.yaml
pnpm --filter @secretary/contracts generate

# consumir tipos desde un paquete del workspace
import type { Schemas } from '@secretary/contracts'
```

El paquete es `private` y no se publica: se resuelve por workspace (`packages/*` en `pnpm-workspace.yaml`).

## Próximo paso

1. Documentar el resto del API de `services/api` en `docs/specs/openapi.yaml`.
2. Generar tipos en CI y fallar si `src/api.ts` quedó desactualizado.
3. Validar requests/responses contra el contrato en tests de integración.

Mientras tanto **no** se debe crear un segundo contrato divergente.
