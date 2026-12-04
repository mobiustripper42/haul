---
schema: 1
id: DEC-069
title: "The employee discount is worked out at each charge, never stored"
topic: "Product rules"
status: "active"
date: "2026-12-04"
ruling: "An employee's discount is worked out from the mark and the setting each time a charge or a price is made, and is never stored on the subscription, so a mark or percent changed today shows in the next weekly charge."
claims:
  - kind: "spec"
    target: "§7.14"
  - kind: "file"
    target: "src/employee-discount.ts"
    note: "discountedCents and memberDiscountPercent: the one place the price and who gets it are decided"
  - kind: "test"
    target: "src/employee-discount.test.ts"
revisit_if: "An employee asks why their price rose with no word, or a member's discount must hold after the mark comes off"
---

## DEC-069: The employee discount is worked out at each charge, never stored

Issue 316. A member with the employee mark, or an admin, pays the `employee_discount_percent` setting off every Supper
Club charge (`docs/SPEC.md` § 7.14). The subscription stores the full price as `weekly_cents`; the discounted amount is
written only where it is charged, on the ledger row and as `first_charge_cents`. Every charge and every screen calls
`discountedCents` on the total of the picks, with the percent from `memberDiscountPercent`, so the mark and the setting are
read as they stand then. `enrolWeek` is the one second copy of the rule, in SQL, and the repository contract holds the two
together.

The charge run totals the week's picks and does not read `weekly_cents` (DEC-033), so the stored weekly amount can stay
the full price. A week already on the ledger keeps its amount.

The cost is that setting or removing the mark, or changing the percent, changes the member's next weekly charge with no email
telling them. The admin who changes the mark tells the person (the admin handbook says so); an email on a mark change is a
future idea.

See also DEC-049 (the percent is a settings row) and DEC-033.
