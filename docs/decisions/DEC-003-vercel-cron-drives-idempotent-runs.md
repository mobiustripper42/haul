---
schema: 1
id: DEC-003
title: "Every scheduled run is idempotent; Vercel Cron fires it"
topic: "Stack & hosting"
status: "active"
date: "2026-10-25"
ruling: "Each scheduled run is safe to fire twice or to miss, because work is recorded before it is done and picked up by the next run. What fires it is Vercel Cron, declared in vercel.json (issue 177); no run is built against one scheduler's shape."
claims:
  - kind: "spec"
    target: "§7.3"
revisit_if: "A missed or doubled run actually costs a member a charge or an email, or volume outgrows one cron invocation"
---

## DEC-003: Every scheduled run is idempotent; Vercel Cron fires it

Drafted 2026-10-25, back to draft 2026-11-13 with no host account, active again with task 2.3's
route. The scheduler is Vercel Cron (issue 177, 2026-12-05), sending `CRON_SECRET` as the bearer
the route checks: the charge run hourly, since each firing settles pending charges; the menu run at
13:00 and 14:00 UTC all year, the second a backup (Eric). Each authorized firing reads the database.

No scheduler promises exactly-once delivery, so correctness cannot depend on one. The charge
run writes a ledger row before charging and uses it as the idempotency key; a run that dies leaves
pending rows for the next one, and a run that fires twice finds the work done. The ledger is the
queue, so no queue service is needed.

A queue such as Inngest or QStash stays behind a port until a missed run actually happens. A run
that never fires at all is caught by the health endpoint sheepdog polls, not by cron itself.
