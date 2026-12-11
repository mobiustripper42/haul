# Haul — Project Context

Everything specific to **this** project. The `CLAUDE.md` shell reads this file at session start and treats it as authoritative for project-specific facts. Nothing here syncs from jig; it's yours to edit freely.

## What We're Building

A thin app on top of Square for Ohio City Farm (Cleveland): a weekly Supper Club meal subscription
charged at a cutoff, then CSA shares, delivery, pickup check-in and reports. Square keeps the money
and the customer directory; Haul owns cutoffs, skip and switch, members' account pages, menus, pick lists
and exports. "Haul" is internal only — the product is Ohio City Farm's. Full scope: `docs/SPEC.md`.

Roles:
- **Admin** — Lenny and Michael at the farm: members, menus, week closures, exports
- **Member** — subscribes, pays, skips, switches, manages their own details and language
- **Operator** — the developer, editing configuration through SQL and seeds

## Stack

- **Web** — Next.js (App Router), one app: the admin's pages are under `app/admin`, the member's are plain segments beside it
- **Domain core** — framework-free TypeScript, consumed by Next (muster's pattern)
- **Database** — Postgres: local in dev, Crunchy Bridge in production
- **Hosting/target** — Vercel, at `members.ohiocityfarm.com`, no proxy (DEC-002). The account is on the Pro plan (Eric, 2026-12-10): weigh Vercel's Pro limits and billing, never Hobby's
- **Payments** — Square only (Web Payments SDK, Customers, Cards, Payments)
- **Email** — Resend, behind a port
- **Env** — `env.example` names every variable the app reads except Vercel's own `VERCEL_ENV`, and the two only `npm run test:square` and `npm run square:seed` read; git ignores every `.env*` file
- **Testing** — Vitest (DEC-011); Playwright for browser e2e (DEC-023): `npm run test:e2e` by hand, and its own CI job outside `verify`. It runs at desktop and a 375px phone against one `next dev --webpack` on port 4100 with `E2E=1` (`playwright.config.ts`), and reads emailed codes and links from `/dev/outbox`, which answers only when `E2E=1`, never in production
- **Bundler** — webpack, not Turbopack (DEC-012)
- **Styling** — Tailwind v4 through PostCSS; its theme is rebuilt from `design/design-system/tokens.json`, and fonts are vendored in `app/fonts/` (DEC-020)
- **Dev environment** — mill-dev, over Tailscale. The app is on port 4000, because muster holds
  3000, 3200 and 3300 on mill-dev and centerline 3500 and 3600. Open it at `http://mill-dev:4000`.
  Postgres runs in Docker on port 5434, because muster holds 5432 and centerline 5433 (`npm run db:up`)

Why each was chosen: `docs/DECISIONS.md`.

## Commands

Locally-pinned binaries are spelled `npm run <script>` or `./node_modules/.bin/<bin>`, never `npx`.

```bash
# The gate — what /kill-this runs before committing
npm run verify

npm run dev                  # next dev --webpack on port 4000
npm run build                # next build --webpack
npm run typecheck            # the core, under tsconfig.core.json
npm run typecheck:app        # the app, under tsconfig.json
npm run typecheck:db         # the db/ scripts, under the core's compiler options (tsconfig.db.json)
npm run lint                 # app/, components/, src/, db/, e2e/, the project's tests and configs — not jig's scripts/
npm run test                 # vitest run; add a path to run one file. The Postgres suites skip without a database
npm run test:square          # the payments contract against Square's real sandbox (src/adapters/square-payments.sandbox.ts). By hand, never in verify or CI: needs the network and SQUARE_SANDBOX_ACCESS_TOKEN and SQUARE_SANDBOX_LOCATION_ID in .env.local; deletes the customers it creates, and leaves cards and payments in the sandbox account
npm run square:seed          # makes the Square sandbox customers task 1.4's by-hand checks need (db/square-sandbox-customers.ts). By hand, never in verify or CI: needs the network and the sandbox variables in .env.local, and leaves customers in the sandbox account
npm run charge-run [-- --now <ISO instant>] [url]   # fires the charge run once on haul_dev (or the URL given), prints its report and each email; Square when configured, else a fake. By hand, never in verify or CI; the cron route that fires it on a schedule is app/api/charge-run/route.ts (db/charge-run.ts)
npm run menu-run [-- --now <ISO instant>] [url]     # fires the menu run once on haul_dev (or the URL given), prints its report and each email, a fake printing to the console; needs MENU_EMAIL_WEEKDAY in .env.local. By hand, never in verify or CI (db/menu-run.ts)
npm run test:e2e             # playwright test: desktop and mobile on a next dev server on port 4100, over haul_test_e2e. Needs `npm run db:up`; not in verify

# Database (docker-compose.yml)
npm run db:up                # Postgres 17 in Docker on port 5434; --wait until healthy
npm run db:down
npm run db:migrate           # apply pending migrations to haul_dev (or to the URL given)
npm run db:new-migration <name>   # scaffold db/migrations/<UTC stamp>_<name>.sql
npm run db:seed:<name>         # load a named dev seed into haul_dev (or the URL given); re-runnable, local only
npm run db:seed:supper-club    # the Supper Club's product, option types and options; run after a reset or rebuild
npm run db:seed:supper-club -- <url> --production   # production's configuration, written once: refuses when the Supper Club is already there (db/seed.ts)
npm run db:seed:summer-2027    # the Summer 2027 season: one prepaid product, one option type, two sizes (db/seeds/summer-2027.ts)
npm run db:seed:summer-2027 -- <url> --production   # the same on production, written once: refuses when the season is already there, beside the Supper Club (db/seed.ts)
./node_modules/.bin/tsx db/seed.ts menu-library <url> --production   # Lenny's ten menus on no week, written once: refuses unless menus is empty; no npm script (db/seed.ts, db/menu-library.ts)
npm run db:comp <email>        # a real, never-charged Supper Club subscription for an existing member (they sign in once first): no card, the first week paid at 0 cents; local only (db/comp.ts)
npm run db:comp -- <email> <url> --production   # the same on production, behind the URL and --production, as db:seed supper-club
npm run db:declined-card [email] [url]   # sets one active subscription's card to the one Square's sandbox and the fake both decline, so the next charge run declines it; for the lock's recipe. By hand, local only, re-runnable (db/declined-card.ts)
npm run db:unknown-charge [email] [url]   # sets one member's paid signup row back to pending, its charge still sent, and raises its amount by $1, so the next charge run finds a payment for the wrong amount and emails the admins. By hand, local only (db/unknown-charge.ts)
npm run db:seed:week-lists     # the weekly lists' by-hand week: the twelve subscribers' meals, a week credit, a decline and a skip, for the default week and the one before it (runs the subscribers seed first)
npm run db:reset:dev           # empty every table in haul_dev but the migration ledger
npm run db:rebuild:dev         # drop and recreate haul_dev (or the URL given) empty, apply every migration; local only, does not seed

# Decision records
npm run gen:decisions        # regenerate docs/DECISIONS.md after adding a record
npm run check:decisions

# Dictionary
npm run gen:dictionary       # regenerate docs/DICTIONARY.md after editing docs/dictionary.yml
npm run check:dictionary

# Every check:* script runs in `npm run verify`; the `verify` script in package.json is the list
```

## Additional Docs

| File | Purpose |
|------|---------|
| `docs/BRAND.md` | Brand and visual direction, written from the design handoff |
| `design/` | The design handoff as uploaded (`HANDOFF.md`, `design-system/`, `screens/`); `design-system/tokens.json` is the source of the theme in `app/globals.css` |
| `docs/USER_STORIES.md` | What each role does — still the jig template, not yet written |
| `docs/DEV_REFERENCE.md` | Deploy + review reference |
| `docs/RUNBOOK.md` | Production: how it was stood up, the two database users, the January cutover |
| `docs/FUTURE_IDEAS.md` | Ideas caught but not planned |
| `docs/DICTIONARY.md` | One name per concept. Generated from `docs/dictionary.yml` by `npm run gen:dictionary`; never edited by hand |
| `docs/sources/` | The requirements, Lenny's answers and the market scan, verbatim |

## Workflow Mechanisms

| Slot | What it answers | This project |
|---|---|---|
| **Proof** | What counts as a check written before the change | A Vitest test, colocated as `*.test.ts` beside the code (`scripts/*.test.mjs` for repo tooling), naming the acceptance criterion it covers; or, for a criterion only a browser can reach (a flow across pages, cookies through redirects), a Playwright spec in `e2e/`, named the same way. A check never asserts fixed user-facing text, typed or read from `src/messages/`; words are checked at the hand-back |
| **Proof command** | How to run the checks covering what you touched | `npm run test -- <path>`; an e2e spec with `npm run test:e2e -- <path>`, after `npm run db:up` |

## Median gaps

| Gap | Why the default is wrong here |
|---|---|
| Every screen is two designs, desktop and mobile, both first class | A competent default builds responsive-from-mobile and calls desktop done. Here a new screen is not specced until both designs are named, and a change says where it goes at both widths; tablet uses mobile |
| Configuration is edited with SQL and seeds | A default builds admin CRUD for every table. Here an admin screen exists only where the farm must act without the developer (DEC-007) |
| Refunds and store credit are manual in Square | A default payment flow includes refunds. Here the app builds neither, and a week closed after its cutoff is a week credit, not a refund (DEC-005 as DEC-033 restates it; DEC-033 also says what a week credit holds; `docs/SPEC.md` §7.3) |
| Every UI string goes through translation files | A default hard-codes English and translates later. Here a bare string fails lint from task 0.4 on |
| A pull request's "Verify by hand" setup is the dev server | The only written recipe for reaching a screen is `@ui-reviewer`'s (`.claude/ui-context.md` § Reaching a screen: port 4100, the e2e database, an env-variable line), so a default copies it into the plan for Eric (pull request #152). His setup is `npm run db:up`, `npm run db:migrate`, the seeds the task needs, `npm run dev` on port 4000 — no URLs, no env line, no port 4100 |
| "Verify by hand" means Eric is the admin and the member, in the app, end to end | A default verifies with a seed, a report and a test, and calls it checked. Here a seed makes only the state nobody would click to make: configuration, a calendar, filler members. Everything the task is about, Eric makes with his fingers the way the admin or the member would, through the app's own screens, including any real charge through the sandbox. Then he checks the result where the admin and the member would see it: the app's pages, the emails, and the provider's own records. A step the admin or the member could not see is not a verify-by-hand step. A seed re-run must leave a sandbox customer and card on file standing — only `db:reset:dev` clears them |

## Blast-Radius Triggers

The first money paths, from task 1.2 (the Square port):

- `src/ports/payments.ts`
- `src/adapters/square-payments.ts`
- `src/adapters/fake-payments.ts`
- `src/customer-match.ts`
- `src/signup.ts`
- `src/pickup-week.ts`
- `src/charge-run.ts`
- `src/ledger-charge.ts`
- `src/update-card.ts`
- `src/products.ts`
- `src/employee-discount.ts`
- `src/email-change.ts`
- `app/api/charge-run/route.ts`
- `db/charge-run.ts`
- `app/api/cron-auth.ts`
- `app/supper-club/actions.ts`
- `app/account/card/actions.ts`
- `app/account/weeks/actions.ts`
- `app/services.ts`
- `src/adapters/postgres-repository.ts`, when the diff touches `enrolWeek`, `confirmSignupRows`, `markChargeSent`, `abandonCharge` or `switchPicks`
- `src/adapters/in-memory-repository.ts`, when the diff touches `enrolWeek`, `confirmSignupRows`, `markChargeSent`, `abandonCharge` or `switchPicks`

Task 1.4 (the signup charge) added `src/signup.ts` and `src/pickup-week.ts`. Task 2.2 (the charge run) added `src/charge-run.ts` and `src/ledger-charge.ts`. The Phase 1 retro's review (issue 301) added nine of the files after `src/ledger-charge.ts`: the card update's charge, the price a signup charges, the Square customer's email, the cron entry and its bearer check, the two actions that start a charge, the choice between Square and the fake, and the four ledger writes. The repository rows name only those writes and `switchPicks`, because the whole file changes in most data tasks. Issue 316 (the employee discount) added `src/employee-discount.ts`: every charge and every price takes its amount from it. Issue 359 (Phase 2 retro) added the by-hand charge run (`db/charge-run.ts` repeats the Square-or-fake choice, `paymentsFrom`), the meal switch and its `switchPicks`, which sets the weekly price, and the fake repository's ledger writes, the test substrate the money tests run on.

## Never silently

Read at the spec walk's Rarity, risk and burden stop (`.claude/skills/build-task/task-spec.md`). The few things in this project that must never fail unnoticed, each with the fallback that catches it. A case one of these covers takes that fallback without debate, before rarity or burden is weighed. Keep it to a few lines: a long list is a list nobody applies.

One line each: `<what must never fail unnoticed>` → `<who or what catches it, and where that's written down>`.

- **Money in: a payment Square took means a subscription exists, or an admin knows** → the charge run looks the payment up at Square on its next firing and confirms the row (`settle` in `src/charge-run.ts`). The run loops over every product (`listProducts`) to look up its lost charges, so a share's included, and enrols weeks for the Supper Club only (`requireSupperClub`; DEC-064). One Square took for a different amount, or whose lookup or confirming write fails, is written to `audit_log` as `charge_outcome_unknown` (`recordOutcomeUnknown` in `src/ledger-charge.ts`; the signup writes the same entry in `src/signup.ts`). A row Square has no payment for writes nothing and stays `pending`. The charge run then emails every admin one email per firing listing the rows newly unknown, each row once (`tellAdmins` in `src/charge-run.ts`; a `charge_unknown_told` event per admin per row records it); the signup, the share purchase and the card update email nobody, their rows having a charge out for the run's lookup to find

## Migration Protocol (project)

Plain SQL files in `db/migrations/`, applied in filename order by `db/migrate.ts` and recorded in
`_migrations` with each file's checksum (DEC-013). Forward only after a merge: a mistake in a
merged migration is fixed by the next file.

- **Create one with `npm run db:new-migration <name>`**, never by hand — the UTC stamp keeps filename order chronological
- **A migration is editable until its pull request merges, never after.** `migrate` refuses an applied file that changed (or is gone) and applies nothing; rebuild a local database with `npm run db:rebuild:dev`, then reseed. Test databases rebuild themselves
- **Before creating one**, `gh pr list` for open pull requests touching the same table (the shell's rule)
- **Tests never add files to `db/migrations/`** — `migrate` takes a directory, and its tests use a temporary one
- **A merged migration is never edited, deleted or renamed** — `npm run check:migrations`, in `verify`, fails the branch that does (`scripts/check-migrations.mjs`)
- **Every migration runs as the same database user.** The default privileges that give a new table's rights to `haul_app` bind to the user that set them (`db/migrations/20261115001527_app_role.sql`); a table made by anyone else has none of them. The schema check reports such a table when pointed at its database (`db/schema-check.ts`), but the build runs it only on test databases; production's guard is the runbook's rule that one user migrates (`docs/RUNBOOK.md`) (DEC-037)

## Conventions

- **Money** — integer cents everywhere, never floats
- **Time** — cutoffs and pickup windows are computed in America/New_York. A column holding a moment is `timestamptz`; a Cleveland wall-clock time (a pickup day, the cutoff) is `date` or `time`. The schema check fails a `timestamp` without time zone, and a text column named like a time (`_at`, `_date`, `_time`, `_since`, `_until`) (`db/schema-check.ts`, DEC-017)
- **Ports** — every outside service sits behind a port with a permanent fake adapter; the fake is the test substrate. A contract runs the same assertions against the fake and the real adapter (`ls src/adapters/*-contract.ts`): Postgres in CI, Resend over a stubbed `fetch`, Square's sandbox by hand through `npm run test:square`
- **Audit** — every table not on `AUDIT_EXEMPT` in `db/schema-check.ts` carries the audit trigger; a test enforces it (DEC-019)
- **App database role** — the app connects as `haul_app`, which reads and writes the business tables, only reads `audit_log`, and cannot touch `_migrations`, truncate or change schema; dev reaches it through `asAppRole` (`app/services.ts`). A table whose rights differ goes on `APP_RIGHTS_EXCEPTIONS` in `db/schema-check.ts`, which fails the build on drifted rights (DEC-037)
- **Admin pages** — every admin page, server action and route calls `requireAdmin()` (`app/session.ts`) first; no check lives in a layout, which would not cover a server action. `app/admin/admin-guard.test.ts` fails a page, route or server action under `app/admin/` that does not open with it (DEC-018)
- **UI components** — every look a screen uses is one component in `components/ui/` (`ls components/ui/*.tsx`); a button's kind is a TypeScript prop, not a class; lint fails a raw `<a>`, `<button>`, `<input>` (a hidden one is exempt), `<label>`, `<h1>`–`<h6>`, `<main>` or `<img>`, and a component's class in a class string, outside that folder (DEC-024; DEC-050 for `<a>`, DEC-068 for `<img>`)
- **UI classes** — token utilities only, from `app/globals.css`; lint fails a raw value, a `style` prop, a low-contrast text colour and a gold fill outside `btn-primary`. A token is added to `design/design-system/tokens.json` and the `@theme` both: `app/theme.test.ts` holds them to each other both ways (DEC-020)
- **UI strings** — in `src/messages/`, rendered with `t()` from `getTranslator()` in `app/language.ts`; a bare string in a `.tsx` component fails lint. No i18n library: `src/i18n.ts` and `Intl`, and a plural string is a `<key>.one` / `<key>.other` pair picked by `pluralKey`; the cancel page's credit line, picked by hand, predates it (DEC-015)
- **List rows** — a row shows one main action; one other goes beside it as a quiet button, two or more under More. `RowActions` (`components/ui/row-actions.tsx`) draws that; the admin calendar is the only list on it, and another moves to it when a row grows a third action (DEC-048)
- **Taps** — a button that sends a form is `Button type="submit"`, which rings and turns off for at least 600ms and until the answer, the rest of the page locked until the answer; a form that loads a whole page, with no pending state to follow, passes `loadsPage`. An in-app link, a download excepted, rings and locks nothing (`components/ui/submit-button.tsx`, DEC-051)
- **Forms assume their script runs** — a form that changes with its script is sent by the server as the script keeps it, with no fallback for a page whose script never runs: Weekly lists has no Show week, and an `untilChanged` Save is sent off (DEC-057)
- **Dates** — every date shown, on a screen or in an email, is formatted in `src/pickup-week.ts` (`formatPickupDate`, `formatShortDate`, `monthDay`, `weekTitle`), never page by page. They hold a month to its day with U+00A0, the space after a weekday's comma left breakable; the Spanish same-month week title in `src/messages/es.ts` is left as it is while translations are on hold (DEC-059)
- **User-facing text** — src/messages/en.ts
- **Admin handbook** — a change to an admin screen, or to a chore the app leaves to a person, updates `admin.handbook.text` in `src/messages/en.ts` in the same pull request; no test catches a stale step (issue 147). A pull request into a `feature/<name>` branch does not edit it: it adds a line saying what changed to that feature's draft pull request body, and the handbook is updated once before the feature merges into `main` (Eric, 2026-12-08)
- **Help page** — a change to a rule the Help page states updates `help.text` (`src/messages/help.en.ts`) in the same pull request; no test catches a stale answer.

- **Core and app** — the core under `src/` never imports Next, React or `app/`; lint fails if it does. Core imports carry `.js`; the app reaches the core as `@core/<file>.js`
- **Database access** — only `src/adapters/pg-connect.ts` imports `pg`; lint fails anywhere else. It applies TLS to every connection, so a caller gets a pool or client from `createPool` / `createClient` and can't forget it (DEC-001)
- **Settings** — a new number the farm or the operator tunes that is not about one product is a row in the `settings` table, key and text value, not a product column or a constant (`MENU_EMAIL_WEEKDAY` and `COMPS_COUNT_TOWARD_CAP` predate it and stay env); it is read through `wholeNumberSetting` (`src/settings.ts`) with a fallback, and written by SQL and `db/seeds/supper-club.ts`, never by a screen. A new setting is an insert, not a migration. Production's seed runs once, so a new setting's production row is a hand-run insert (`docs/RUNBOOK.md`); the fallback covers until it runs
- **Signed tokens** — a token signed under the session secret, other than the session cookie, signs `<purpose>:` before its subject, so none made for one purpose passes for another; a new one picks its own prefix ending in a colon (`MENU_EMAIL_TOKEN_PREFIX` in `src/menu-email-link.ts`)
- **Sign-in** — `src/sign-in/` imports only its own files and `node:` built-ins (its tests and store contract also `vitest`), and knows a member only as a subject with an id and an email; lint fails anything else, so a shared library can replace the folder
- **Postgres-backed tests** — start from `TEST_DATABASE_URL` in `src/adapters/test-database.ts`, call `requireTestDatabase` (skips locally, fails when `CI` is set; DEC-014), and use a database of their own through `ensureTestDatabase`
- **CI** — `.github/workflows/ci.yml` runs `verify` against a `postgres:17` service, and e2e as its own job, on pull requests, and on pushes to `main` and `feature/**`; it sets `CI`, so the Postgres suites cannot skip there

## Workflow Notes (project)

Start empty. Add one the first time something costs you twenty minutes.
