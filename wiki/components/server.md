---
title: Server Application
type: entity
responsibility: Express MVC backend providing REST APIs, authentication, and database orchestration.
sources:
  - services/api/app.js
synced: 9803cd0a
sources_key: 7f9e3f55b3ce
related:
  - ../architecture.md
  - ./client.md
  - ./whatsapp-bridge.md
generated: { by: antigravity/gemini-flash, at: 2026-10-27T05:07:00Z }
verified: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# Server Application

The server is an Express.js backend providing REST endpoints for administrative, medical, and patient interactions.

## Responsibilities & Layers

- **Security & Middlewares**:
  - Global rate limiting configured on all incoming requests ([services/api/app.js:33](../../services/api/app.js#L33)).
  - Request logging with Morgan and custom sanitization via `safeJsonReplacer` ([services/api/app.js:49](../../services/api/app.js#L49)).
  - Background scheduler initialization ([services/api/app.js:58](../../services/api/app.js#L58)).
- **Doctor Context Resolution**:
  - Middleware intercepts `x-doctor-id` header to bind current doctor context to requests ([services/api/app.js:115](../../services/api/app.js#L115)).
- **Modular Routing**:
  - Authentication routes at `/api/auth` ([services/api/app.js:122](../../services/api/app.js#L122)).
  - Appointments at `/api/appointments` ([services/api/app.js:124](../../services/api/app.js#L124)).
  - Financial operations and accounts at `/api/finances` ([services/api/app.js:133](../../services/api/app.js#L133)).
  - WhatsApp webhook and interaction endpoints at `/api/whatsapp` ([services/api/app.js:127](../../services/api/app.js#L127)).
- **Centralized Error Handling**:
  - Global Express error handling middleware mounted at the end of the pipeline ([services/api/app.js:155](../../services/api/app.js#L155)).
