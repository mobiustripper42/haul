---
schema: 1
id: DEC-063
title: "Every charge is a Square order with one line: product, picks and week"
topic: "Payments"
status: "active"
date: "2026-11-30"
ruling: "Each charge creates a Square order with one typed-in line, the product as its name, the picks as its variation and the week as its note, and pays it; a payment's note is not used. An order is reused while its ledger row says the same thing."
claims:
  - kind: "file"
    target: "src/adapters/square-payments.ts"
    note: "charge makes the order, then the payment against it"
  - kind: "file"
    target: "src/ledger-charge.ts"
    note: "chargeLine and orderKey"
revisit_if: "The farm adopts Square's catalog, an unpaid open order shows anywhere the farm reads, or the second call makes the charge run too slow"
---

## DEC-063: Every charge is a Square order with one line

Issue 297. Square showed every charge as Custom Amount. A payment's note was tried and
rejected: Square's item sales report files a note-only payment under Custom Amount, with no
description. An order's line item is what the transaction list, payment detail and item sales
report all name.

The order is made under a key that hashes the ledger row's id, its amount and the line, so a
resend or a new attempt on an unchanged row pays the same order, and a row that changed gets a
new one. Square refuses a second payment against a paid order; the adapter reads the order
back after a refused payment and answers `OrderAlreadyPaidError`, which is never a refusal:
the week's payment exists, and the charge run's lookup finds it. Unpaid orders stay open at
Square on purpose (`docs/RUNBOOK.md`, Gotchas).

How long Square keeps an order's key was not looked up: the sandbox trials repeated a key
within minutes. Past that, an unchanged row gets a new order, and the charge run's lookup is
the guard, as it was before.

Honors DEC-004, DEC-010 and DEC-053.
