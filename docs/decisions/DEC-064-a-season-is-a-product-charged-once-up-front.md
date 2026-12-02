---
schema: 1
id: DEC-064
title: "A season is a product charged once up front"
topic: "Payments"
status: "active"
date: "2026-11-30"
ruling: "A season is a product charged once up front. A share is a subscription to it, and its one payment is the ledger row for its first pickup week. The charge run resolves every product's lost charges and enrols weeks for weekly products only."
claims:
  - kind: "column"
    target: "products.billing"
  - kind: "file"
    target: "src/charge-run.ts"
revisit_if: "A second prepaid product needs its own wording, a bouquet season is built, or task 4.4 changes how a prepaid week is enrolled"
amends_spec:
  - section: "6.2"
    scope: "a share is paid once, on its first pickup week's ledger row"
  - section: "7.3"
    scope: "the charge run resolves every product's lost charges"
---

## DEC-064: A season is a product charged once up front

Issue 282. A share has no payments table: it is a subscription to the season's product, and its
one payment is its first pickup week's ledger row, at the full price. `products.billing` marks
that, not `subscriptions.weekly_cents`, which enrolment never reads. Code reads `billing`
(`isPrepaid`), never the product's name. The sales window is data: whether sales close at the
first pickup is the seed's value. Late joins are not pro-rated. A bouquet season fits the
fields (weekly, with a last pickup date) and needs code to run. One product per member is the
main case, both the rare one; DEC-026 is unchanged.

The run looks up every product's lost charges (the money-in rule), enrols the Supper Club's
weeks only, never a prepaid week, and sends its confirmation and receipt for weekly products
only: both name the Supper Club. A share's confirmation is task 3.6.

Left for task 4.4: the run charging a prepaid row on the card on file, its decline email
naming the Supper Club, and what closing a prepaid week means. Left for task 3.5: what a
share's order line says; DEC-063 holds.

Honors DEC-053 and DEC-063.
