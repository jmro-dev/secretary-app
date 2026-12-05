# Contratos compartidos

Fuente de verdad de los contratos entre clientes (`apps/web`, `apps/mobile`, `apps/desk`) y servicios (`services/api`, `services/ai`).

## Estado actual

Todavía no hay un contrato consolidado del API real. El único contrato formal existente es:

- `apps/desk/openapi.yaml` — contrato inicial de la app de escritorio, hoy limitado a `GET /health`.

## Próximo paso

1. Documentar el API real de `services/api` en un único `openapi.yaml`.
2. Moverlo acá y que los tres clientes lo consuman.
3. Generar tipos/validadores desde el contrato y usarlos en CI (`chelo-harness test` / Hurl).

Mientras tanto **no** se debe crear un segundo contrato divergente.
