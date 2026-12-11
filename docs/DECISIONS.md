# Haul — Decisions

Decisions about Haul, each with an id (`DEC-###`). Ids are burned and never reused.

**Every record is schema v1** and the corpus started on 2026-10-25, so there are no frozen
records. `ruling` is the one line a person reads; `claims` say what the record asserts about the
spec or the tree; the body stays under 2000 bytes.

**One decision, one file**, at `docs/decisions/DEC-###-<slug>.md`. This index is generated: edit a
record and run `npm run gen:decisions`. `npm run check:decisions` fails the build on a stale index.

**A change of mind is a new record**, carrying `supersedes: [DEC-###]`; the old record flips to
`status: superseded` with `superseded_by`. Records that merely relate name each other in plain
**see also** prose.

Muster decisions are cited by number only ("muster's record 020"), never by id, because they live
in the sibling repo and are background, not rulings for Haul.

## Index

### Stack & hosting
- DEC-002 — No proxy in front of Vercel

### Payments
- DEC-064 — A season is a product charged once up front

### Data model
- DEC-065 — A product's pickup days are day counts from its week's Sunday

### Product rules
- DEC-061 — The Square member and order import is not built

### Interface
- DEC-073 — An admin page names its product in its address, and its header holds its links
- DEC-074 — The signed-out header carries the product links
- DEC-075 — A page shows what it can in place and redirects only with a reason
- DEC-076 — Admin keeps the compact type scale; public and member pages go comfortable

_**This file is GENERATED** by `npm run gen:decisions` —
edit `docs/decisions/DEC-*.md`, not this file. `npm run check:decisions` fails on a stale index, a
duplicate id, an unknown topic, an unlanded SPEC amendment, or a reference to a decision
that does not exist._
