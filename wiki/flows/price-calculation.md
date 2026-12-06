---
title: Medical Service Pricing Flow
type: flow
responsibility: Pricing resolution through doctor tariffs, institution coverage, and patient copays.
sources:
  - db/schema/01-schema.sql
  - services/api/utils/finance/priceCalculator.js
synced: 9803cd0a
sources_key: ee548a38752d
related:
  - ../architecture.md
  - ./appointment-booking.md
  - ../decisions/db-procedures-for-financial-invariants.md
generated: { by: antigravity/gemini-flash, at: 2026-10-27T05:07:00Z }
verified: { by: antigravity/gemini-4-hydrogen, at: 2026-12-06T05:59:00Z }
---

# Medical Service Pricing Flow

Pricing logic is centralized in the database deterministic function `fn_calculate_service_price`.

## Calculation Hierarchy

The algorithm resolves the fee using three tiers of configuration:

1. **Base Doctor Tariff**:
   - Resolved from `doctors` based on service type (`consultation`, `prescription`, `medical_license`, `certificate`, or `virtual_consultation`) ([db/schema/01-schema.sql:1647-1655](../../db/schema/01-schema.sql#L1647-L1655)).
2. **Institution Base Price**:
   - If `institution_id` is supplied, fetches `institutions.base_price` ([db/schema/01-schema.sql:1658-1660](../../db/schema/01-schema.sql#L1658-L1660)).
3. **Patient Copay Adjustments**:
   - Resolves `tariff_percent` and `tariff_override` from `patients` ([db/schema/01-schema.sql:1663-1665](../../db/schema/01-schema.sql#L1663-L1665)).
   - A non-null `tariff_override` supersedes percentage and base rates directly.

## Node.js Invocation

The Node.js backend delegates price calculations to the stored function through `priceCalculator.calculatePrice` ([services/api/utils/finance/priceCalculator.js:10-15](../../services/api/utils/finance/priceCalculator.js#L10-L15)), ensuring backend services do not re-implement mathematical rounding or tariff rules in JavaScript.
