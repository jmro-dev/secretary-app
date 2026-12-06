---
title: WhatsApp Bridge
type: entity
responsibility: Go daemon managing WhatsApp Web session, QR authentication, and event webhooks.
sources:
  - services/whatsapp-bridge/main.go
synced: 9803cd0a
sources_key: ff59f5e4af85
related:
  - ../architecture.md
  - ./server.md
generated: { by: antigravity/gemini-flash, at: 2026-10-27T05:07:00Z }
verified: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# WhatsApp Bridge

The WhatsApp Bridge is an independent daemon written in Go that interfaces with WhatsApp Web using the `whatsmeow` library.

## Architecture & Responsibilities

- **Session Store**:
  - Uses SQLite at `data/examplestore.db` to maintain session encryption keys and pairing tokens ([services/whatsapp-bridge/main.go:28](../../services/whatsapp-bridge/main.go#L28)).
- **Connection Management**:
  - Thread-safe state tracking for reconnection attempts and QR code regeneration ([services/whatsapp-bridge/main.go:38-42](../../services/whatsapp-bridge/main.go#L38-L42)).
  - Helper `isClientAuthenticated` allows injection during tests ([services/whatsapp-bridge/main.go:47](../../services/whatsapp-bridge/main.go#L47)).
- **Integration with Backend**:
  - Forwards incoming messages and delivery statuses to Express server webhook endpoints, allowing automated appointment reminders and messaging.
