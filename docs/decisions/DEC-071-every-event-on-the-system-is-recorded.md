---
schema: 1
id: DEC-071
title: "Every event on the system is recorded"
topic: "Data model"
status: "active"
date: "2026-12-05"
ruling: "Every event on the system is recorded in audit_log: a run's firing, an admin's download and a sign-in each leave a row, and an entry that records nothing gives a reason from a fixed list the gate checks."
claims:
  - kind: "spec"
    target: "§7.8"
  - kind: "file"
    target: "src/audit-entry-points-check.ts"
  - kind: "file"
    target: "src/record-event.ts"
  - kind: "file"
    target: "app/admin/csv-response.ts"
  - kind: "test"
    target: "app/audit-entry-points.test.ts"
supersedes:
  - DEC-028
revisit_if: "The audit log's size troubles Postgres, or an event a person asks about turns out to leave no row"
amends_spec:
  - section: "7.8"
    scope: "every event on the system is recorded, and the gate fails an entry that records nothing without a reason from the fixed list"
---

## DEC-071: Every event on the system is recorded

Issue 340. DEC-028 recorded an event only where the trigger could not tell the story, so a run that did nothing and a
CSV download left no row. Everything else of DEC-028 stands: every row names who acted, events go in through
`audit_event()`, a failed write is logged and stops nothing.

- **A firing** (`charge_run`, `menu_run`) is one row each time the route is called with the secret: one that did nothing,
  was skipped (DEC-038) or crashed too, a crash holding the error for the report. Keyed on the cron path, acted by the run.
  `recordFiring` writes it. A call without the secret is a 404, unrecorded.
- **A CSV download** (`export`) is the admin's own event: the file and its row count. `recordExport` writes it.
- **No event** takes a `NoneReason`, never free text. The gate fails a cron route that records no firing and a `.csv` route that records no export.

Sign-out and `keepOldEmail` stay unrecorded. The runs add about 9,500 rows a year; no ceiling is set.
