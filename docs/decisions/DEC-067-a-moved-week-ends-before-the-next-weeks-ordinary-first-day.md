---
schema: 1
id: DEC-067
title: "A moved week ends before the next week's ordinary first day"
topic: "Product rules"
status: "active"
date: "2026-12-02"
ruling: "A moved week's last day comes before the next week's ordinary first day, where it used to stop at the next week's cutoff date. The first day still comes after the week's own cutoff date. The app checks both; the database neither bound."
claims:
  - kind: "spec"
    target: "§7.2"
  - kind: "file"
    target: "src/pickup-week.ts"
    note: "checkMove and nextWeekFirstDay"
  - kind: "test"
    target: "src/pickup-week-calendar.test.ts"
revisit_if: "Two moves leave two weeks' pickups overlapping, or a member comes on the wrong day because the where-line named a weekday with no date"
amends_spec:
  - section: "7.2"
    scope: "a moved week's last day comes before the next week's ordinary first day"
---

## DEC-067: A moved week ends before the next week's ordinary first day

Eric, 2026-12-02: with pickup on Sunday and Monday, "pickup on Tuesday or Wednesday is fine", but not any date. The
limit no longer follows the cutoff: it is the day before the next week's ordinary first day (`nextWeekFirstDay`).

Two cases are left to people (Eric: "I think we trust the humans are not going to do that"):

- Two moves, each allowed alone, can overlap: week N to Friday and Saturday, N+1 to Tuesday and Wednesday. Pages order
  weeks by their Sunday, so an account names N as next while N+1 is today. No charge is affected. The admin sees both on
  Weeks and moves one back. Revisit the first time it happens.
- The where-line names a weekday with no date, so a week moved seven or more days past its menu email reads as the
  nearer one. The week's dated title sits beside it on every surface. Revisit when a member turns up on the wrong day.

Weekly lists opening on the week still being picked up is the admin handbook's. See also DEC-031, DEC-066.
