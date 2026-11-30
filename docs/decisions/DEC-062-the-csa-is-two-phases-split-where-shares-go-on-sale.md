---
schema: 1
id: DEC-062
title: "The CSA is two phases, split where shares go on sale"
topic: "Product rules"
status: "active"
date: "2026-11-29"
ruling: "The CSA is built in two phases. Phase 3 sells summer 2027 shares before January 1, 2027, the season seeded by SQL. Phase 4 is the rest, with the product builder. Delivery is Phase 5, pickup check-in 6, reports 7."
claims:
  - kind: "spec"
    target: "§8"
  - kind: "spec"
    target: "§3"
  - kind: "file"
    target: "docs/PROJECT_PLAN.md"
revisit_if: "Phase 3 is not on sale by January 1, 2027, or the farm needs a second season before the Phase 4 product builder exists"
amends_spec:
  - section: "2"
    scope: "the product builder is Phase 4"
  - section: "3"
    scope: "summer shares on sale before January 1, 2027 (Phase 3); every other CSA function is Phases 4–7"
  - section: "6.2"
    scope: "the CSA spans Phases 3 and 4"
  - section: "6.3"
    scope: "delivery is Phase 5"
  - section: "7.2"
    scope: "a product's pickup days are Phase 3, a season's weeks Phase 4, delivery windows Phase 5"
  - section: "7.11"
    scope: "check-in is Phase 6 and delivery Phase 5"
  - section: "8"
    scope: "five phases after Phase 2, 8.3 to 8.7: CSA on sale, the CSA through its season, delivery, pickup check-in, reports"
---

## DEC-062: The CSA is two phases, split where shares go on sale

Eric, 2026-11-29. The app sells summer 2027 shares from about January 1, so Phase 3 is only what
selling a share and seeing who bought it needs. That one season is seeded by SQL (DEC-007);
selling it needs no builder.

Everything else the CSA needs is Phase 4: the product builder, pickup locations, season weeks,
donate this week, season lists. Delivery moves to Phase 5, pickup check-in to Phase 6 and reports
to Phase 7, a placeholder (§8.7). Phases 4–7 are due May 1, 2027.

Rows and points are in `docs/PROJECT_PLAN.md`. See also DEC-061 (no Square import), and DEC-007
and DEC-027, whose product builder is task 4.1.
