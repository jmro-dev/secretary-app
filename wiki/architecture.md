---
title: System Architecture
type: architecture
responsibility: Overview of Secretary App monorepo structure, subsystems, and runtime boundaries.
sources:
  - pnpm-workspace.yaml
  - services/api/app.js
  - apps/web/src/main.jsx
  - apps/mobile/package.json
  - apps/desk/package.json
  - services/ai/package.json
  - services/whatsapp-bridge/main.go
  - packages/contracts/package.json
  - db/README.md
  - infra/README.md
synced: 9803cd0a
sources_key: e1c76c5a710a
generated: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:46:03Z }
---

# System Architecture

Secretary App is a medical office and clinical management platform designed to coordinate doctors, medical secretaries, patients, and financial transactions. Its monorepo separates client applications, backend services, shared contracts, database artifacts, and deployment infrastructure into distinct top-level directories while keeping them in a single repository.

## Layout Evolution

Earlier revisions used flat top-level folders (`client/`, `server/`, `mobile/`, `whatsapp-bridge-go/`) and root-level Compose files. Commit `bd21fa96` reorganized the repository into layered directories (`apps/`, `services/`, `packages/`, `db/`), `8eb392ac` moved Compose stacks into `infra/compose/`, and `4cfb6482` consolidated the live MariaDB/MySQL schema and non-PII catalogs under `db/`.

## Monorepo Boundaries and Workspace Scope

```
secretary-app/
├── apps/                       # Frontend clients
│   ├── web/                    # React 19 SPA (in root pnpm workspace)
│   ├── mobile/                 # Expo / React Native (own npm lockfile)
│   └── desk/                   # Tauri 2 desktop app (own npm lockfile)
├── services/                   # Backend deployables
│   ├── api/                    # Express v5 + Knex API (in root pnpm workspace)
│   ├── ai/                     # Standalone Fastify AI sidecar (own pnpm lockfile)
│   └── whatsapp-bridge/        # Standalone Go daemon (whatsmeow + SQLite)
├── packages/contracts/         # OpenAPI types shared across web & api (in workspace)
├── db/                         # MariaDB/MySQL schema, catalogs & drift analysis
└── infra/                      # Docker Compose stacks (infra/compose/) & backup scripts
```

Only `apps/web`, `services/api`, and `packages/*` belong to the root pnpm workspace ([pnpm-workspace.yaml:1-6](../pnpm-workspace.yaml#L1-L6)). `apps/mobile`, `apps/desk`, `services/ai`, and `services/whatsapp-bridge` are deliberately excluded so their native/Expo/Tauri/Go toolchains and independent lockfiles do not collide ([pnpm-workspace.yaml:7-12](../pnpm-workspace.yaml#L7-L12)).

## Subsystems

1. **Web Client (`apps/web/`)**:
   - Single-Page Application built with React 19, React Router, and Vite ([apps/web/src/main.jsx:36](../apps/web/src/main.jsx#L36)).
   - Organised with Atomic Design, CSS Modules, and Context providers; see [components/client.md](./components/client.md).

2. **Mobile and Desktop Clients (`apps/mobile/`, `apps/desk/`)**:
   - `apps/mobile` is an Expo Router / React Native companion app ([apps/mobile/package.json:2-3](../apps/mobile/package.json#L2-L3)).
   - `apps/desk` is a Tauri 2 + React 19 desktop wrapper ([apps/desk/package.json:2-16](../apps/desk/package.json#L2-L16)).

3. **Backend API (`services/api/`)**:
   - Express v5 REST API running on Node.js ([services/api/app.js:47](../services/api/app.js#L47)) with an MVC + Repository layered architecture.
   - Integrates with MariaDB/MySQL via connection pooling, Knex, and stored routines for financial and booking invariants; see [components/server.md](./components/server.md).

4. **WhatsApp AI Sidecar (`services/ai/`)**:
   - Standalone Fastify microservice (`edi3-ai-production`) deployed independently from `services/api` ([services/ai/package.json:2-28](../services/ai/package.json#L2-L28), [infra/README.md:47](../infra/README.md#L47)).
   - Stateless with respect to relational state; `services/api` injects dynamic config and live clinical context per turn.

5. **WhatsApp Bridge (`services/whatsapp-bridge/`)**:
   - Standalone Go daemon using `whatsmeow` and SQLite session persistence ([services/whatsapp-bridge/main.go:28-31](../services/whatsapp-bridge/main.go#L28-L31)).
   - Manages QR authentication and relays messaging events between WhatsApp and `services/api`; see [components/whatsapp-bridge.md](./components/whatsapp-bridge.md).

6. **Shared Contracts (`packages/contracts/`)**:
   - Generates TypeScript API types (`@secretary/contracts`) from the OpenAPI spec for consumption by `apps/web` and `services/api` ([packages/contracts/package.json:2-18](../packages/contracts/package.json#L2-L18)).

7. **Database (`db/`)**:
   - Owns the canonical MariaDB/MySQL schema (`db/schema/01-schema.sql`), non-PII catalog seeds (`db/seeds/01-catalogos.sql`), and drift/inventory analysis (`db/analysis/`); no runtime service owns the schema ([db/README.md:15-18](../db/README.md#L15-L18)).
   - Gap in progress: `db/migrations/` exists as the target location, while incremental SQL migration scripts (`26_*` through `37_*`) currently still live under `services/api/scripts/migrations/`.

8. **Infrastructure (`infra/`)**:
   - Docker Compose definitions for development and production live in `infra/compose/` and must be invoked from the repository root with `--project-directory .` so relative volume mounts and `.env` resolution match the explicit `secretary-app` project name ([infra/README.md:5-23](../infra/README.md#L5-L23)).
   - Encrypted daily backup and restore-drill scripts live in `infra/scripts/`.

## Core Flows and Conventions

- **Appointment Scheduling**: Managed via [flows/appointment-booking.md](./flows/appointment-booking.md).
- **Tariffs and Pricing**: Centralized in the database engine, detailed in [flows/price-calculation.md](./flows/price-calculation.md).
- **Financial Balances & Debt**: Managed according to [concepts/debt-lifecycle.md](./concepts/debt-lifecycle.md).
- **WhatsApp AI Sidecar**: Delegated clinical triage and tool calling, documented in [flows/whatsapp-ai-assistance.md](./flows/whatsapp-ai-assistance.md).
- **Database Encapsulation**: Rationale documented in [decisions/db-procedures-for-financial-invariants.md](./decisions/db-procedures-for-financial-invariants.md).
- **Audit Retention**: Daily MariaDB purge policy documented in [decisions/transaction-audits-retention-policy.md](./decisions/transaction-audits-retention-policy.md).
