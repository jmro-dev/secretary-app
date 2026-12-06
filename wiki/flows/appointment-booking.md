---
title: Appointment Booking Flow
type: flow
responsibility: End-to-end appointment creation, slot concurrency validation, and transaction creation.
sources:
  - db/schema/01-schema.sql
synced: 9803cd0a
sources_key: d70a212df8a1
related:
  - ../architecture.md
  - ./price-calculation.md
  - ./whatsapp-ai-assistance.md
  - ../concepts/debt-lifecycle.md
  - ../decisions/db-procedures-for-financial-invariants.md
generated: { by: antigravity/gemini-flash, at: 2026-10-27T05:07:00Z }
verified: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# Appointment Booking Flow

Appointment creation is executed via the atomic stored procedure `sp_book_appointment` in MySQL.

## Execution Sequence

1. **Concurrency Validation**:
   - The procedure verifies that no non-cancelled appointment already occupies the requested doctor and time slot ([db/schema/01-schema.sql:2110-2114](../../db/schema/01-schema.sql#L2110-L2114)).
   - If occupied, it raises a custom SQL error `slot_already_taken` ([db/schema/01-schema.sql:2117](../../db/schema/01-schema.sql#L2117)).
2. **Appointment Record Creation**:
   - Inserts record into `appointments` with default `pending` status ([db/schema/01-schema.sql:2121-2127](../../db/schema/01-schema.sql#L2121-L2127)).
   - Captures `LAST_INSERT_ID()` ([db/schema/01-schema.sql:2129](../../db/schema/01-schema.sql#L2129)).
3. **Financial Transaction Allocation**:
   - If bonified (`p_bonified = 1`), inserts a zero-value transaction with status `paid` and method `bonified` ([db/schema/01-schema.sql:2133-2140](../../db/schema/01-schema.sql#L2133-L2140)).
   - Otherwise, invokes `fn_calculate_service_price` ([db/schema/01-schema.sql:2153](../../db/schema/01-schema.sql#L2153)).
   - If an insurance institution is associated, splits the total cost between the patient's share and the institution's coverage ([db/schema/01-schema.sql:2156-2161](../../db/schema/01-schema.sql#L2156-L2161)).
   - Inserts pending income transactions on account for both shares ([db/schema/01-schema.sql:2164-2181](../../db/schema/01-schema.sql#L2164-L2181)).
