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
- DEC-001 — Stack: Next.js and Postgres; the hosts are chosen when their accounts exist
- DEC-002 — No proxy in front of Vercel
- DEC-003 — Every scheduled run is idempotent; Vercel Cron fires it
- DEC-010 — Outside services sit behind ports with fakes; real adapters are chosen late
- DEC-011 — Vitest and ESLint; the gate type-checks, lints, tests and builds
- DEC-012 — Dev and build run on webpack, not Turbopack
- DEC-014 — CI runs the gate against Postgres; the Postgres suites skip locally, fail in CI
- DEC-016 — Members sign in by an emailed 6-digit code into a 30-day signed cookie
- DEC-021 — e2e is Playwright on one next dev server, in CI only, with a dev outbox
- DEC-022 — Five wrong codes lock sign-in by code; an emailed link signs the member in
- DEC-023 — e2e is Playwright on one next dev server; its dev outbox answers only there
- DEC-038 — One charge-run firing at a time, by a lease in the database

### Payments
- DEC-004 — Square only, charged by Haul's own loop: first week at signup, then at cutoff
- DEC-005 — Refunds and store credit are manual; a late closure earns a week credit
- DEC-034 — The charge run enrols only the week whose cutoff last passed
- DEC-035 — A week credit is spent at enrolment, as a paid 0-cent row
- DEC-040 — A declined week's charge after a card update is claimed on its own row
- DEC-041 — A closed week's declined row is never charged, and a card save deletes it
- DEC-052 — Every charge Haul sends Square says the seller started it
- DEC-053 — A member-present charge goes to the token first; the card is saved from it
- DEC-063 — Every charge is a Square order with one line: product, picks and week
- DEC-064 — A season is a product charged once up front

### Data model
- DEC-006 — Product choices are option types and options, priced by sum
- DEC-009 — Every table is audited by a Postgres trigger
- DEC-013 — Migrations are plain SQL files, named by UTC timestamp, forward only
- DEC-017 — A moment is timestamptz; a Cleveland wall-clock time is date and time
- DEC-018 — An admin is a member with the role admin, checked on each admin page
- DEC-019 — Audit by trigger, with an exempt list
- DEC-025 — Sign-in events go in the audit log through audit_event()
- DEC-026 — A member holds one or more subscriptions, to any product
- DEC-027 — Product, option type and option names are data
- DEC-028 — Every audit row names who acted; events only where the trigger can't tell
- DEC-031 — A pickup week is named by its ordinary Sunday, moved or not
- DEC-032 — A week credit is a meal of the picks that were charged
- DEC-033 — A week credit holds the picks in effect for the week it answers for
- DEC-037 — The app connects as haul_app, which cannot rewrite the audit log or truncate
- DEC-065 — A product's pickup days are day counts from its week's Sunday
- DEC-070 — A menu is one dish per kind, with a swap per later meal
- DEC-071 — Every event on the system is recorded
- DEC-072 — A sent email is recorded at the email port

### Product rules
- DEC-007 — Configuration is edited with SQL and seeds, not admin screens
- DEC-029 — An account is a member row whose email a sign-in code confirms
- DEC-030 — The pickup-weeks calendar is an admin screen, not SQL
- DEC-036 — The weekly menu is published by the daily run
- DEC-039 — A token signed under the session secret names its purpose
- DEC-042 — A subscription is locked at one decline
- DEC-045 — A locked subscription can neither skip nor switch
- DEC-046 — A comp is a subscription column, written by db:comp
- DEC-049 — Settings are rows in one key-value table, not product columns or env
- DEC-054 — A member sees a week's menu once the farm assigns it, marked Proposed
- DEC-061 — The Square member and order import is not built
- DEC-062 — The CSA is two phases, split where shares go on sale
- DEC-066 — The menu email goes to the week whose cutoff last passed
- DEC-067 — A moved week ends before the next week's ordinary first day
- DEC-069 — The employee discount is worked out at each charge, never stored

### Interface
- DEC-008 — Every screen has a desktop and a mobile design, both first class
- DEC-015 — UI strings are translated in the core, without an i18n library
- DEC-020 — Styling is Tailwind v4, its theme rebuilt from the design's tokens
- DEC-024 — Every look a screen uses is one component, and lint refuses a hand-built copy
- DEC-043 — Screens are English; emails follow the member's language
- DEC-044 — Spanish is not required per key; a missing key renders in English
- DEC-047 — The signed-in header is one bar: links inline from 1024px, a drawer below
- DEC-048 — A list row shows one main action; two or more others go under More
- DEC-050 — In-app links are next/link, drawn only in components/ui/
- DEC-051 — Every tap shows it landed, and a sending form locks the page
- DEC-055 — A signed-in member is never sent to another page for lacking a subscription
- DEC-056 — An admin sees one interface at a time; the page picks it and a switch crosses
- DEC-057 — A form assumes its script runs: the server sends it as the script keeps it
- DEC-058 — A Save off until changed reads Saved, and a save that lands shows no Notice
- DEC-059 — A week's name keeps the full month, a single day the short one, a month its day
- DEC-060 — An address with no page answers 404 with the farm's page, never a redirect
- DEC-068 — A photo is a file in public/photos, drawn by the one Photo component
- DEC-073 — An admin page names its product in its address, and its header holds its links
- DEC-074 — The signed-out header carries the product links

_**This file is GENERATED** by `npm run gen:decisions` —
edit `docs/decisions/DEC-*.md`, not this file. `npm run check:decisions` fails on a stale index, a
duplicate id, an unknown topic, an unlanded SPEC amendment, or a reference to a decision
that does not exist._
