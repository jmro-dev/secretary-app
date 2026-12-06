---
title: Transaction Audits Retention Policy
type: decision
responsibility: Why transaction_audits is purged after one year via a scheduled MariaDB event.
sources:
  - db/migrations/37_schema_deuda.sql
synced: 9803cd0a
sources_key: a8d65a31378a
reversible: true
related:
  - ../architecture.md
  - ./db-procedures-for-financial-invariants.md
generated: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# Transaction Audits Retention Policy

## Context

`transaction_audits` is populated automatically by database triggers (`trg_audit_transaction_insert`, `trg_audit_transaction_update`, `trg_audit_transaction_delete`) on every financial mutation, producing roughly two audit rows per transaction with no upper bound. Without pruning, audit query performance and backup sizes grow indefinitely.

## Decision

Implement a daily scheduled MariaDB event (`ev_purge_transaction_audits`) that deletes `transaction_audits` rows older than one year ([db/migrations/37_schema_deuda.sql:29-34](../../db/migrations/37_schema_deuda.sql#L29-L34)). Retention can be extended to two years if local medical compliance requires it, and rollback is a single `DROP EVENT`.

## Discarded Alternatives

- **Node.js scheduler job**: Gives application-level logging, but adds code maintenance for a pure database housekeeping task.
- **No automatic purge**: Simplest initially, but risks unbounded table growth impacting audit queries and backups.
