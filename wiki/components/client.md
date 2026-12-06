---
title: Web Client
type: entity
responsibility: React 19 single-page application with atomic design, CSS modules, and context providers.
sources:
  - apps/web/src/main.jsx
synced: 9803cd0a
sources_key: 2ceb6aecedf5
related:
  - ../architecture.md
  - ./server.md
generated: { by: antigravity/gemini-flash, at: 2026-10-27T05:07:00Z }
verified: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# Web Client

The web client provides the main administrative and clinical interface for secretaries and physicians.

## Entry Point and Context Stack

The application mounts on `#root` wrapped in React StrictMode and React Router ([apps/web/src/main.jsx:36](../../apps/web/src/main.jsx#L36)).

Global state is organized across modular context providers ([apps/web/src/main.jsx:39-45](../../apps/web/src/main.jsx#L39-L45)):
- `AuthProvider`: Session and user credential state.
- `LanguageProvider`: Internationalization helper and active dictionary.
- `MessageProvider`: Toast and user notification system.
- `ConfigProvider`: Workspace and environment settings.
- `DoctorProvider`: Active doctor filter context for multi-practitioner offices.
- `SearchProvider`: Global search suggestions and query states.
- `ModalProvider`: Dynamic modal dialog coordinator.

Global CSS variables and design tokens are declared in `apps/web/src/index.css` ([apps/web/src/main.jsx:26](../../apps/web/src/main.jsx#L26)), while all UI components enforce scoped CSS modules.
