---
schema: 2
id: DEC-065
title: "A product's pickup days are day counts from its week's Sunday"
topic: "Data model"
status: "active"
date: "2026-12-02"
shapes:
  - "docs/SPEC.md §7.2"
choice: "A product's pickup days are two whole numbers on its row, counted from its week's Sunday; the week keeps its Sunday label (DEC-031)."
rejected:
  - option: "A database check on the two numbers"
    why: "The developer writes them (DEC-007), in a seed read in its pull request."
revisit_if: "An admin can write a product's pickup days (task 4.1), or they must change mid-season without changing past weeks"
---

## DEC-065: A product's pickup days are day counts from its week's Sunday

Issue 283. The numbers default to 0 and 1, the Supper Club's. No database check holds them: the
developer writes them (DEC-007), in a seed read in its pull request. A wrong number files a signup's
charge under the wrong week or drops an unpaid row early; changing one mid-season changes past weeks.

A read that starts at a product's first week calls `firstWeek` in `src/pickup-week.ts`, never
`firstPickupDate`: a first pickup day after its week's Sunday puts that Sunday before the date.

Left for task 4.4: `admin.weeks.movedFrom`'s "Sunday and Monday", and a one-day product's
moved-week title. Left for tasks 3.5 to 3.7: the share's pickup line.

Honors DEC-031 and DEC-007.
