---
schema: 1
id: DEC-066
title: "The menu email goes to the week whose cutoff last passed"
topic: "Product rules"
status: "active"
date: "2026-12-02"
ruling: "The daily run emails the menu of the week whose cutoff last passed, on the configured weekday, while it is open and not over, and stamps it sent. The public page shows the current week's once stamped. The off link is the signed member id."
claims:
  - kind: "file"
    target: "src/menu-run.ts"
    note: "runMenuRun"
  - kind: "file"
    target: "src/menu-email-link.ts"
  - kind: "column"
    target: "week_menus.sent_at"
  - kind: "column"
    target: "members.menu_emails"
  - kind: "env"
    target: "MENU_EMAIL_WEEKDAY"
supersedes:
  - DEC-036
revisit_if: "The farm wants the menu on the page before its email, a changed menu re-sent, the off link to expire, or a menu put on after the next cutoff emailed"
---

## DEC-066: The menu email goes to the week whose cutoff last passed

DEC-036 emailed the current week: the earliest open one whose pickup is not over. A week moved late (DEC-067) then
held the next week's email until its own pickup ended. So the email's week is the one just charged (DEC-034), looked up
among the listed weeks: closed, over or not listed means no email, and the run does not reach ahead. The public page
keeps the current week, so it shows the week still being picked up.

The rest is DEC-036's, unchanged. `GET /api/menu-run`, behind the charge run's bearer, does both jobs, each idempotent
by what it leaves (DEC-003). The email goes on the first `MENU_EMAIL_WEEKDAY` after the week's cutoff date, once it holds
a menu, to members with a `paid` or `declined` row whose preference is on. The `sent_at` stamp makes it once and is what
the page reads. Taking the menu off deletes the stamp, so one put on later is sent again; changing it does not. The
reminder is an audit event (DEC-028). The off link is the member id signed under the session secret: no column, no
expiry. See also DEC-039, DEC-054.
