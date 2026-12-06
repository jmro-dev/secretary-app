# Wiki Log

## 2026-12-06

* **wikipoke-ingest (reconcile)**: reconciled all wiki pages against `9803cd0a` and the monorepo layout (`apps/`, `services/`, `db/`, `infra/`).
  - Updated `components/client.md`, `components/server.md`, `components/whatsapp-bridge.md`, `concepts/debt-lifecycle.md`, `decisions/db-procedures-for-financial-invariants.md`, `flows/appointment-booking.md`, `flows/price-calculation.md`, and `flows/whatsapp-ai-assistance.md` to current paths and line anchors.
  - Added frontmatter, source citations, and `index.md` / `architecture.md` links for `decisions/transaction-audits-retention-policy.md`.
* **wikipoke-query**: updated [architecture.md](./architecture.md) to reflect the current layered monorepo separation (`apps/`, `services/`, `packages/contracts/`, `db/`, `infra/`) introduced across `bd21fa96`, `8eb392ac`, and `4cfb6482`.
  - Documented root `pnpm-workspace.yaml` boundaries vs. independently locked/deployed packages (`apps/mobile`, `apps/desk`, `services/ai`, `services/whatsapp-bridge`).
  - Noted the current migration split (`db/migrations/` empty while `services/api/scripts/migrations/` holds SQL migrations `26`–`37`) and `infra/compose/` root invocation requirement.

## 2026-11-20

* **Manual edit (targeted)**: updated the action vocabulary in [flows/whatsapp-ai-assistance.md](./flows/whatsapp-ai-assistance.md) after `#710` — `EXECUTE_ACTION` is the generic action, `CREATE_PENDING_BOOKING` remains valid for compatibility. The broader 36-commit drift reported by the hook is still pending a full `wikipoke-ingest` reconcile.

## 2026-11-16

* **wikipoke-ingest (reconcile)**: reconciled drift up to commit `48185ad7`.
  - Added [flows/whatsapp-ai-assistance.md](./flows/whatsapp-ai-assistance.md) documenting the stateless sidecar integration with `edi3-ai-production`, `aiConfigService` dynamic caching, sequential inbound queue, and human-in-the-loop invariants.
  - Reconciled stale citations in `concepts/debt-lifecycle.md`, `decisions/db-procedures-for-financial-invariants.md`, `flows/appointment-booking.md`, and `flows/price-calculation.md` following migration and schema additions (`clinic_knowledge_documents`).
  - Updated `architecture.md` and `index.md` linking the new WhatsApp AI flow.
  - Advanced checkpoint `.wikipoke-state.json` to `48185ad766e9270566eebd29958ad5215e57d536`.

## 2026-11-14

* **wikipoke-ingest (reconcile)**: reconciled drift up to commit `cffa5a1b`.
  - Re-verified citations and updated `sources_key` on `architecture.md`, `components/client.md`, and `components/server.md`.
  - Line anchors reconciled with Sentry global integrations and route additions.
  - Advanced checkpoint `.wikipoke-state.json` to `cffa5a1b`.

## 2026-10-27

* **wikipoke-ingest (seed)**: initial seed of Secretary App code wiki.
