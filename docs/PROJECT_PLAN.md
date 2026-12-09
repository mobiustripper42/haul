# Haul — Project Plan

**Start date:** 2026-10-24
**Target:** Supper Club on sale December 1, 2026 (Phase 1); running unattended before the first
January 2027 pickup (Phase 2); summer 2027 CSA shares on sale before January 1, 2027 (Phase 3);
every CSA function by May 1, 2027 (Phases 4–7).
**Critical path:** from the farm — Square production credentials, DNS for
`members.ohiocityfarm.com`, their existing legal text, and whether a member can hold several
subscriptions (spec open questions 13 and 17). Each has lead time code cannot make up.

---

## Estimation Method

Fibonacci scale (2, 3, 5, 8, 13). See `VELOCITY_AND_POKER_GUIDE.md` for definitions.
All estimates from planning poker between Eric and Claude, 2026-10-24/25. Where we disagreed, the
higher number won.
Phase 3 was pokered between Eric and Claude on 2026-11-29: tasks 3.1–3.13 in the planning chat, one
task per turn, and tasks 3.14 and 3.15 in a Claude Code session. Phases 4–7 carry draft numbers
only and are pokered at each phase's start. Tasks 2.17–2.19, the two discounts, were pokered between
Eric and Claude in a Claude Code session on 2026-12-03.
Tests are baked into every task estimate — no separate testing tasks.
Every screen is two designs, desktop and mobile, and the points include both.
Hours for pricing, and how they were derived: `docs/ESTIMATE-2026-10-25.md` (a dated snapshot).
The delivery forecast from Phase 0's measured pace: `docs/ESTIMATE-2026-11-02.md` (a dated snapshot).

---

## Phase 0: Foundation

Docs, the skeleton, the data layer, and the cross-cutting pieces every later task stands on:
translation, email, auth, the admin guard and audit.

| # | Task | Points | Notes |
|---|------|--------|-------|
| 0.1 | Scaffold commit, spec, context, plan, future ideas, first decision records | 3 | [x] [#4](https://github.com/mobiustripper42/haul/issues/4) |
| 0.2 | Next skeleton, framework-free core, the gate | 3 | [x] [#5](https://github.com/mobiustripper42/haul/issues/5) · Muster's tsconfig split and `@core/*` alias; check whether webpack is still needed |
| 0.3 | Local Postgres, migrations, repository port with in-memory and Postgres adapters; CI | 8 | [x] [#6](https://github.com/mobiustripper42/haul/issues/6) · Contract test runs both adapters; TLS inside the constructor. CI runs the gate against a Postgres service; repo goes public for the Actions minutes. Re-pointed from 5 on 2026-10-26 |
| 0.4 | i18n: translation files, language resolution, Spanish proof page | 3 | [x] [#7](https://github.com/mobiustripper42/haul/issues/7) · Lint rule fails on a bare string |
| 0.6 | Email port (fake and Resend adapters, templates through i18n) and email-code auth: 6-digit code, session, rate limit | 8 | [x] [#9](https://github.com/mobiustripper42/haul/issues/9) · Ported from muster. Brings in Playwright, desktop and 375px projects from the start (DEC-008); the full e2e run is CI only. Re-pointed from 3 on 2026-10-26. 0.5 (2, [#8](https://github.com/mobiustripper42/haul/issues/8)) folded in on 2026-10-27 |
| 0.7 | Admin role and guarded admin area | 3 | [x] [#10](https://github.com/mobiustripper42/haul/issues/10) · Tests: signed out, member, expired session |
| 0.8 | Audit by trigger on every table | 5 | [x] [#11](https://github.com/mobiustripper42/haul/issues/11) · **@architect pass.** Test fails if a table lacks the trigger |
| 0.9 | Sign-in screens to the settled design, desktop and mobile | 5 | [x] [#19](https://github.com/mobiustripper42/haul/issues/19) · Added during P0 retro |
| 0.10 | Dev seeds: named, re-runnable seed commands for by-hand checks, and a dev reset | 3 | [x] [#21](https://github.com/mobiustripper42/haul/issues/21) · Added during P0 retro |
| 0.11 | Sign-in: a five-guess lock and an emailed sign-in link | 8 | [x] [#22](https://github.com/mobiustripper42/haul/issues/22) · Added during P0 retro |
| 0.12 | Playwright harness and the sign-in round trip in e2e | 5 | [x] [#31](https://github.com/mobiustripper42/haul/issues/31) · Added during P0 retro |
| 0.13 | Sign-in events in the audit log: sign-ins, locks and rate-limit refusals | 5 | [x] [#34](https://github.com/mobiustripper42/haul/issues/34) · Added during P0 retro |
| 0.14 | UI consistency, app half: one component per look, and lint refuses a hand-built copy | 5 | [x] [#38](https://github.com/mobiustripper42/haul/issues/38) · Added during P0 retro |
| 0.15 | UI consistency, workflow half: @ui-reviewer per task and per phase | 3 | [x] [#40](https://github.com/mobiustripper42/haul/issues/40) · Added during P0 retro |

**Phase 0 total: 33 pts**

**Ejection point:** the environment is trustworthy. Nothing user-facing exists yet.

**Demo:** the gate, green, from a clean checkout; a page in Spanish; signing in by code.

---

## Phase 1: Supper Club on sale

A member can sign up, pay for their first week and hold one of the ~50 spots. Due December 1, 2026.

| # | Task | Points | Notes |
|---|------|--------|-------|
| 1.0 | Migrations editable until merged: a checksum in `_migrations`, a refusal on a changed file, test databases rebuilt from empty | 3 | [x] [#30](https://github.com/mobiustripper42/haul/issues/30) · Reopened at the Phase 0 retro: `/build-task` makes an edited migration common (task 0.13). Before 1.1, the first migration task |
| 1.1 | Seeded Supper Club product: option types, options, cap, cutoff and first-pickup settings | 5 | [x] [#53](https://github.com/mobiustripper42/haul/issues/53) · SQL and seeds only. **Blocked on spec open question 13** |
| 1.2 | Square port: fake and sandbox adapters (Customers, Cards, Payments), email match | 8 | [x] [#54](https://github.com/mobiustripper42/haul/issues/54) · Template: muster's `fake-payment.ts` discipline |
| 1.3 | Public signup page | 5 | [x] [#55](https://github.com/mobiustripper42/haul/issues/55) · Pickers generated from option types; placeholder recurring-charge wording until 1.12. Signup confirms the email by code, using 0.6's flow, before the member is created. Signup needs its own wrong-guess limit: 0.6's is kept per member, and no member exists yet at signup (issue #22) |
| 1.4 | Card on file and first-week charge; ledger table | 13 | [x] [#56](https://github.com/mobiustripper42/haul/issues/56) · Fold candidate with 1.6; consent checkbox and its record. Ledger key depends on spec open question 13 |
| 1.5 | Cap: reserve, charge, confirm or release | 3 | [x] [#57](https://github.com/mobiustripper42/haul/issues/57) · Muster's guarded write |
| 1.6 | Signup confirmation email | 2 | [x] [#58](https://github.com/mobiustripper42/haul/issues/58) |
| 1.7 | Admin member list and CSV | 3 | [x] [#59](https://github.com/mobiustripper42/haul/issues/59) · Cards on mobile. The first second admin surface, so it adds a test that every page, route and server action under `app/admin/` calls `requireAdmin` first — the CSV route included (DEC-018) |
| 1.8 | Production: Vercel, Crunchy, Cloudflare, DNS, Resend, runbook | 5 | [x] [#60](https://github.com/mobiustripper42/haul/issues/60) · Optimistic — DNS is the farm's. Account ownership: spec open question 18. Add haul's Crunchy CA to `src/adapters/pg-connect.ts` (`TRUST`'s `ca`). The app's database user gets no privileges on `audit_log` and no `TRUNCATE` on any table (DEC-019), and EXECUTE on `audit_event()` (DEC-025) |
| 1.9 | Square production cutover and smoke test | 2 | [x] [#61](https://github.com/mobiustripper42/haul/issues/61) · Fold candidate with 1.10 |
| 1.10 | Wix link and go-live checklist | 2 | [x] [#62](https://github.com/mobiustripper42/haul/issues/62) |
| 1.12 | Consent wording; terms and privacy pages; legal footer in the email template | 2 | [x] [#63](https://github.com/mobiustripper42/haul/issues/63) · Farm's existing legal text (spec open question 17). Built before 1.11 so its strings get translated |
| 1.11 | Spanish translation pass: machine translation, review, missing-key check in the gate | 2 | [x] [#64](https://github.com/mobiustripper42/haul/issues/64) · Goal is translatable; Spanish is the one language filled in. Later tasks add Spanish for their own strings. Decides, alongside Spanish, whether `/retro`'s `@ui-reviewer` pass covers every language (Eric, 2026-11-02) |
| — | UI review (Phase 0 retro): Every page has an empty title | — | [x] [#43](https://github.com/mobiustripper42/haul/issues/43) · Added during P1 retro |
| — | UI review (Phase 0 retro): Three links read as plain text | — | [x] [#44](https://github.com/mobiustripper42/haul/issues/44) · Added during P1 retro |
| — | UI review (Phase 0 retro): "Send a new code" gives no feedback | — | [x] [#45](https://github.com/mobiustripper42/haul/issues/45) · Added during P1 retro |
| — | UI review (Phase 0 retro): Unselected language option is teal-muted below 14px | — | [x] [#46](https://github.com/mobiustripper42/haul/issues/46) · Added during P1 retro |
| — | UI review (Phase 0 retro): "Admin Page" and "Member Page" are Title Case | — | [x] [#47](https://github.com/mobiustripper42/haul/issues/47) · Added during P1 retro |
| — | UI review (Phase 0 retro): Code page's resend wording is vague | — | [x] [#48](https://github.com/mobiustripper42/haul/issues/48) · Added during P1 retro |
| — | UI review (Phase 0 retro): "min." abbreviation in the rate-limit notice | — | [x] [#49](https://github.com/mobiustripper42/haul/issues/49) · Added during P1 retro |
| — | UI review (Phase 0 retro): Language buttons are not flush with the card's text edge | — | [x] [#50](https://github.com/mobiustripper42/haul/issues/50) · Added during P1 retro |
| — | UI review (Phase 0 retro): Admin page has no header, language switch or sign-out | — | [x] [#51](https://github.com/mobiustripper42/haul/issues/51) · Added during P1 retro |
| — | Phase 1.3a — Every event in the audit log: spec §7.8, a record superseding DEC-025, and a gate check | 8 | [x] [#71](https://github.com/mobiustripper42/haul/issues/71) · Added during P1 retro |
| — | Phase 1.3c — Sign-in and Create Account in the right pane, shared code step | 5 | [x] [#77](https://github.com/mobiustripper42/haul/issues/77) · Added during P1 retro |
| — | UI polish: every styling fix left in Phase 1 | — | [x] [#84](https://github.com/mobiustripper42/haul/issues/84) · Added during P1 retro |
| — | Phase 1.9a — test:square cleans up its sandbox customers; one-off sandbox clear | 2 | [x] [#86](https://github.com/mobiustripper42/haul/issues/86) · Added during P1 retro |
| — | Two intermittent tests: AC11 asserts an order it does not force, AC7 times out | 2 | [x] [#94](https://github.com/mobiustripper42/haul/issues/94) · Added during P1 retro |
| — | Redirect / to the Supper Club; Sign out and Admin buttons in the header; the site footer | 5 | [x] [#97](https://github.com/mobiustripper42/haul/issues/97) · Added during P1 retro |
| — | Supper Club seed: Portioned for 2 at $42, Portioned for 4 at $74, first pickup January 10 | 2 | [x] [#99](https://github.com/mobiustripper42/haul/issues/99) · Added during P1 retro |
| — | Screen fixes: page titles, resend feedback and wording, minutes, option names, sort select, member name, cap wording | 5 | [x] [#101](https://github.com/mobiustripper42/haul/issues/101) · Added during P1 retro |
| — | Data checks: paid_at at payment time, control characters in typed input, fullwidth CSV formula starts | 3 | [x] [#102](https://github.com/mobiustripper42/haul/issues/102) · Added during P1 retro |
| — | Test cleanup 1/5: groundwork and the sign-in screens | 5 | [x] [#107](https://github.com/mobiustripper42/haul/issues/107) · Added during P1 retro |
| — | Test cleanup 2/5: the create-account screens | 3 | [x] [#108](https://github.com/mobiustripper42/haul/issues/108) · Added during P1 retro |
| — | Test cleanup 3/5: the Supper Club page | 5 | [x] [#109](https://github.com/mobiustripper42/haul/issues/109) · Added during P1 retro |
| — | Test cleanup 4/5: the rest of the Supper Club | 5 | [x] [#110](https://github.com/mobiustripper42/haul/issues/110) · Added during P1 retro |
| — | Test cleanup 5/5: header, footer, legal and admin | 3 | [x] [#111](https://github.com/mobiustripper42/haul/issues/111) · Added during P1 retro |
| — | Test cleanup 6/6: the e2e specs | 3 | [x] [#112](https://github.com/mobiustripper42/haul/issues/112) · Added during P1 retro |
| — | Page titles: one check over every page route, not a hand-kept list | 1 | [x] [#121](https://github.com/mobiustripper42/haul/issues/121) · Added during P1 retro |
| — | Word-on-screen sweep: delete app tests that assert a fixed catalog string | 5 | [x] [#122](https://github.com/mobiustripper42/haul/issues/122) · Added during P1 retro |
| — | Workers trial: can Haul run on Cloudflare Workers, with Vercel as the fallback | 3 | [x] [#126](https://github.com/mobiustripper42/haul/issues/126) · Added during P1 retro |
| — | Language switch: signed in, it does nothing — the member's saved language beats the cookie | 2 | [x] [#130](https://github.com/mobiustripper42/haul/issues/130) · Added during P1 retro |
| — | Phase 1.8a — The app's database role and grants | 5 | [x] [#185](https://github.com/mobiustripper42/haul/issues/185) · Added during P1 retro |

**Phase 1 total: 50 pts**

Also labelled `phase:1`, unpointed: the Phase 0 retro's UI review findings, issues #43–#51.

**Ejection point:** the Supper Club is on sale at `members.ohiocityfarm.com` and Lenny can see who
signed up.

---

## Phase 2: Runs without the developer

Everything the Supper Club needs week to week, working unattended. Due before the first January
pickup.

| # | Task | Points | Notes |
|---|------|--------|-------|
| 2.1a | Calendar: weeks from the rule, the `pickup_weeks` table, signup skips closed weeks and shows moved days | 5 | [x] [#133](https://github.com/mobiustripper42/haul/issues/133) · Split from 2.1 (13) on 2026-11-10 into 2.1a, 2.1b and 2.2b; nothing seeded (spec §7.2) |
| 2.1b | Admin calendar: close with a note, reopen before cutoff, move pickup days, week credit grant | 8 | [x] [#149](https://github.com/mobiustripper42/haul/issues/149) · Split from 2.1 on 2026-11-10; menu assignment joins this screen in 2.8 |
| 2.4a | Account pages: your box and the account nav | 5 | [x] [#136](https://github.com/mobiustripper42/haul/issues/136) · Split from 2.4 (5) on 2026-11-11 into 2.4a, 2.4b and 2.4c (Eric): four screens, not one |
| 2.4b | Account pages: upcoming weeks and history, read only | 5 | [x] [#155](https://github.com/mobiustripper42/haul/issues/155) · Split from 2.4 on 2026-11-11; 2.5 and 2.6 add their buttons to its weeks screen |
| 2.4c | Account pages: your details, the email change re-verifies | 5 | [x] [#156](https://github.com/mobiustripper42/haul/issues/156) · Split from 2.4 on 2026-11-11 |
| 2.5 | Skip one or more weeks | 3 | [x] [#137](https://github.com/mobiustripper42/haul/issues/137) · Cutoff enforced on the server |
| 2.6 | Switch size or preference | 3 | [x] [#138](https://github.com/mobiustripper42/haul/issues/138) |
| 2.7 | Cancel, by the member or by an admin for them | 4 | [x] [#139](https://github.com/mobiustripper42/haul/issues/139) · Admin cancel runs the member's cancel and keeps the ledger; a declined subscription is never cancelled automatically. Re-pointed from 2 on 2026-10-26 |
| 2.8 | Menu builder: library, duplicate, edit, assign | 8 | [x] [#140](https://github.com/mobiustripper42/haul/issues/140) · Lenny builds on his phone. The missing-menu email moved to 2.9 on 2026-11-11 (Eric): the emails are built together |
| 2.1c | Email members when a week closes | 3 | [x] [#151](https://github.com/mobiustripper42/haul/issues/151) · Added 2026-11-10 with the split; after 2.1b. Moved 2026-11-11 with 2.2–2.3 beside 2.9: the emails and the charge run are built together, after skip, switch and cancel, which they read (Eric) |
| 2.2 | Charge run against the ledger | 8 | [x] [#134](https://github.com/mobiustripper42/haul/issues/134) · **@architect pass.** Split at spec if it reads as 13. Also picks up stranded signup payments: a `pending` ledger row with a saved card whose charge got no answer (task 1.4, AC10). Also the receipt email for each successful charge (`docs/SPEC.md` §7.3, Eric 2026-11-07); re-point if it grows |
| 2.2b | Spend a week credit in the charge run | — | [x] [#150](https://github.com/mobiustripper42/haul/issues/150) · Split from 2.1 on 2026-11-10; after 2.2. Points set at its spec walk |
| 2.3 | Cron route, real charges, decline email and flag | 5 | [x] [#135](https://github.com/mobiustripper42/haul/issues/135) |
| 2.9 | Weekly menu email and public menu page; missing-menu email | 5 | [x] [#141](https://github.com/mobiustripper42/haul/issues/141) · Unsubscribe link and the preference it sets. The missing-menu email (`docs/SPEC.md` §7.5) moved here from 2.8 on 2026-11-11; re-point at spec if it grows |
| 2.10 | Pick list, skips CSV, printable pickup list | 5 | [x] [#142](https://github.com/mobiustripper42/haul/issues/142) |
| 2.11 | Health endpoint for sheepdog | 3 | [x] [#143](https://github.com/mobiustripper42/haul/issues/143) · Sheepdog itself is out of this plan; includes runtime-error alerts (recipient and channel decided at spec) |
| 2.12 | Backups and witnessed restore drill | 3 | [x] [#144](https://github.com/mobiustripper42/haul/issues/144) |
| 2.13 | Update card and retry declined weeks | 8 | [x] [#145](https://github.com/mobiustripper42/haul/issues/145) |
| 2.14 | Menu translation: port, provider, stored translations | 5 | [#146](https://github.com/mobiustripper42/haul/issues/146) · Closed as not planned |
| 2.15 | Admin handbook for Lenny, with phone screenshots | 3 | [x] [#147](https://github.com/mobiustripper42/haul/issues/147) · Written last; linked from the admin area |
| 2.16 | Rehearsal week in production with real early members | 3 | [#148](https://github.com/mobiustripper42/haul/issues/148) · Eric, Annabel, Lenny as real subscriptions starting that week — no test flag (spec §7.10). After 2.1–2.15. Needs one real Monday cutoff before the first January charge (date pending spec open questions 1, 2, 5); real charges, refunded by hand; fixes it finds are extra · Closed as not planned |
| 2.17 | Promo code at the Supper Club's pay step | 5 | [#317](https://github.com/mobiustripper42/haul/issues/317) · Added 2026-12-03 (Eric). A code the operator writes with SQL or a seed takes its percent off the first charge; later weeks are full price (spec §7.14). No admin screen (DEC-007), no use limit, no end date. The first code is the employee test code, 10%. `/csa` is left out: it has no pay step until task 3.5 · Moved out of Phase 2, to after Phase 3 (Eric, 2026-12-04) |
| 2.18 | Employee mark on a member, set by an admin | 5 | [x] [#315](https://github.com/mobiustripper42/haul/issues/315) · Added 2026-12-03 (Eric). A yes/no on the member, set on the person's admin page, reached from either list on the admin members page: subscribers, and members with no subscription. Re-pointed from 3 to 5: a person who only made an account has no admin page yet, so it is built here, ahead of 4.8, holding the name and the mark. An admin counts as an employee with no mark. The percent is a setting, 10% as the example. Changes no charge by itself. Split from 2.19: as one row they read as 13 |
| 2.19 | A marked member pays the percent off every charge | 8 | [x] [#316](https://github.com/mobiustripper42/haul/issues/316) · Added 2026-12-03 (Eric). After 2.18. The signup charge, every weekly charge and the weekly amount after a switch, plus every screen and email that shows a member their price. The weekly run reuses the comp's 0-cent override in `enrolWeek` (issue 194). A week already on the ledger keeps its amount, and the member is not asked to agree again (spec §7.14) |
| — | Phase 2 — the signed-in header: one Menu at every width, like Muster's, with admin mode | 5 | [x] [#159](https://github.com/mobiustripper42/haul/issues/159) · Added during P2 retro |
| — | Split the repository contract and the Postgres repository along their run*Contract seams | 2 | [x] [#161](https://github.com/mobiustripper42/haul/issues/161) · Added during P2 retro |
| — | UI Polish | — | [#164](https://github.com/mobiustripper42/haul/issues/164) · Closed as not planned · Added during P2 retro |
| — | Phase 2.2c — Charge run confirms stranded signups from Square | 3 | [#172](https://github.com/mobiustripper42/haul/issues/172) · Closed as not planned · Added during P2 retro |
| — | Phase 2.2d — One charge-run firing at a time | 3 | [x] [#174](https://github.com/mobiustripper42/haul/issues/174) · Added during P2 retro |
| — | Setup cron on production host to run charge-run | — | [x] [#177](https://github.com/mobiustripper42/haul/issues/177) · Added during P2 retro |
| — | Phase 2.10b — Weekly lists count the week's members, not today's | 2 | [x] [#183](https://github.com/mobiustripper42/haul/issues/183) · Added during P2 retro |
| — | Phase 2.9b — Drop the unused menuUrl; prefix the menu-email off-link token | 2 | [x] [#186](https://github.com/mobiustripper42/haul/issues/186) · Added during P2 retro |
| — | Language strategy — how Spanish gets tested, and whether it ships in the first release | — | [x] [#187](https://github.com/mobiustripper42/haul/issues/187) · Added during P2 retro |
| — | Phase 2 — Comp subscription: real, never charged | 3 | [x] [#194](https://github.com/mobiustripper42/haul/issues/194) · Added during P2 retro |
| — | Phase 2.13a — Lock a subscription after a declined week | — | [x] [#196](https://github.com/mobiustripper42/haul/issues/196) · Added during P2 retro |
| — | Cancel page: the refund sentence is singular after several credits | 1 | [x] [#197](https://github.com/mobiustripper42/haul/issues/197) · Added during P2 retro |
| — | Phase 2.13b — No skip or switch while a subscription is locked | 5 | [x] [#198](https://github.com/mobiustripper42/haul/issues/198) · Added during P2 retro |
| — | Phase 2.13c — Show a locked week as Locked on Upcoming weeks and History | — | [#199](https://github.com/mobiustripper42/haul/issues/199) · Closed as a duplicate · Added during P2 retro |
| — | Next pickup and next charge ignore the member's skipped weeks | 2 | [x] [#202](https://github.com/mobiustripper42/haul/issues/202) · Added during P2 retro |
| — | Unify the account home and Upcoming weeks | — | [#205](https://github.com/mobiustripper42/haul/issues/205) · Closed as not planned · Added during P2 retro |
| — | Stop the workflow from writing tests that check words | — | [x] [#206](https://github.com/mobiustripper42/haul/issues/206) · Added during P2 retro |
| — | Phase 2.13d — The Locked line after a card update | 2 | [x] [#217](https://github.com/mobiustripper42/haul/issues/217) · Added during P2 retro |
| — | Phase 2 — one account page (merge Your meal, Upcoming weeks, History, card; findable Cancel) | 8 | [x] [#219](https://github.com/mobiustripper42/haul/issues/219) · Added during P2 retro |
| — | Phase 2 — list actions app-wide: a new pattern instead of rows of buttons | 5 | [x] [#220](https://github.com/mobiustripper42/haul/issues/220) · Added during P2 retro |
| — | Phase 2 — three wrong sentences (Close week confirm, $42 for Portioned for 2, Nothing was charged) | — | [x] [#221](https://github.com/mobiustripper42/haul/issues/221) · Added during P2 retro |
| — | Phase 2 — form fields: Square card placeholder, phone mask (and the iPhone footer gap) | — | [x] [#222](https://github.com/mobiustripper42/haul/issues/222) · Added during P2 retro |
| — | Phase 2 — layout follow-ups: sample week bullets, account side by side, week-row badges | 5 | [x] [#230](https://github.com/mobiustripper42/haul/issues/230) · Added during P2 retro |
| — | Phase 2 — a note to members on each week, in the menu email and on the menu page | 8 | [x] [#231](https://github.com/mobiustripper42/haul/issues/231) · Added during P2 retro |
| — | Phase 2 — a dropdown that applies on change, as a shared component | — | [x] [#235](https://github.com/mobiustripper42/haul/issues/235) · Added during P2 retro |
| — | Phase 2 — account card follow-ups: Update your card, Cancel, Skip a week, two gold Saves, the switch-your-meal intro | — | [x] [#238](https://github.com/mobiustripper42/haul/issues/238) · Added during P2 retro |
| — | Phase 2 — tap feedback: a press cue and a pending spinner on every button and link | 5 | [x] [#240](https://github.com/mobiustripper42/haul/issues/240) · Added during P2 retro |
| — | Upcoming weeks and History on one page, side by side on desktop | — | [x] [#243](https://github.com/mobiustripper42/haul/issues/243) · Added during P2 retro |
| — | The current week's menu on the member's week list, linking to /menu | — | [x] [#244](https://github.com/mobiustripper42/haul/issues/244) · Added during P2 retro |
| — | Phase 2 — every in-app link is a next/link | 5 | [x] [#245](https://github.com/mobiustripper42/haul/issues/245) · Added during P2 retro |
| — | A select's chevron: right spacing matches the left | — | [x] [#249](https://github.com/mobiustripper42/haul/issues/249) · Added during P2 retro |
| — | Phase 2 — a card that asks for a bank check is declined at signup in the sandbox | — | [x] [#251](https://github.com/mobiustripper42/haul/issues/251) · Added during P2 retro |
| — | Phase 2 — charge the card the member just entered, then save it from that payment (signup and card update) | — | [x] [#254](https://github.com/mobiustripper42/haul/issues/254) · Added during P2 retro |
| — | Dates: a non-breaking space between the month and the day, and the short month everywhere | — | [x] [#257](https://github.com/mobiustripper42/haul/issues/257) · Added during P2 retro |
| — | The quiet button is always underlined | — | [x] [#258](https://github.com/mobiustripper42/haul/issues/258) · Added during P2 retro |
| — | One way for a signed-in member without an active subscription: Supper Club in the menu, a notice on Your account, no redirects | — | [x] [#260](https://github.com/mobiustripper42/haul/issues/260) · Added during P2 retro |
| — | Cards: equal padding on every side, and less of it on a phone | — | [x] [#262](https://github.com/mobiustripper42/haul/issues/262) · Added during P2 retro |
| — | Members list: see at once who is active and who is cancelled | — | [x] [#263](https://github.com/mobiustripper42/haul/issues/263) · Added during P2 retro |
| — | Admin and member sessions: signed in as one or the other, with a switch | 5 | [x] [#266](https://github.com/mobiustripper42/haul/issues/266) · Added during P2 retro |
| — | Weekly lists: 12 weeks in calendar order, the current week selected | — | [x] [#272](https://github.com/mobiustripper42/haul/issues/272) · Added during P2 retro |
| — | Weekly lists: only active subscriptions get a box | — | [#276](https://github.com/mobiustripper42/haul/issues/276) · Closed as not planned · Added during P2 retro |
| — | Square shows each charge as Custom Amount: name the subscription instead | — | [x] [#297](https://github.com/mobiustripper42/haul/issues/297) · Added during P2 retro |
| — | Emails carry a Reply-To, so a member's reply reaches the inbox the farm reads | — | [x] [#300](https://github.com/mobiustripper42/haul/issues/300) · Added during P2 retro |
| — | Phase 1 retro: context review | 2 | [x] [#301](https://github.com/mobiustripper42/haul/issues/301) · Added during P2 retro |
| — | Move pickup days: a week's last day may run up to the next week's pickup, not its cutoff | 3 | [x] [#309](https://github.com/mobiustripper42/haul/issues/309) · Added during P2 retro |
| — | A menu is five dishes, one per kind, with the Omnivore dish where it differs | — | [x] [#321](https://github.com/mobiustripper42/haul/issues/321) · Added during P2 retro |
| — | The Supper Club page: Gavin's Write-Up, the photo and a fixed sample week | — | [x] [#322](https://github.com/mobiustripper42/haul/issues/322) · Added during P2 retro |
| — | Lenny's nine menus loaded on production as a library | — | [x] [#323](https://github.com/mobiustripper42/haul/issues/323) · Added during P2 retro |
| — | Mockups: the menu editor, the menu page and the Supper Club page, reworked 2026-12-04 | 1 | [x] [#324](https://github.com/mobiustripper42/haul/issues/324) · Added during P2 retro |
| — | The two boxes are Herbivore and Omnivore, Herbivore first | — | [x] [#325](https://github.com/mobiustripper42/haul/issues/325) · Added during P2 retro |
| — | The menu page shows its join panel to a member who already has the Supper Club | — | [x] [#330](https://github.com/mobiustripper42/haul/issues/330) · Added during P2 retro |
| — | Web basics before go-live: favicon, robots.txt, link previews, security headers | 3 | [x] [#334](https://github.com/mobiustripper42/haul/issues/334) · Added during P2 retro |
| — | Cloudflare in front of members.: proxy it, or say we don't | — | [#335](https://github.com/mobiustripper42/haul/issues/335) · Closed as not planned · Added during P2 retro |
| — | Link-preview image from the Supper Club photo | 1 | [x] [#339](https://github.com/mobiustripper42/haul/issues/339) · Added during P2 retro |
| — | Every event is logged: a new record, run firings, exports, sign-out, and the gate | 5 | [x] [#340](https://github.com/mobiustripper42/haul/issues/340) · Added during P2 retro |
| — | Every email sent writes an audit event with Resend's message id | 3 | [x] [#341](https://github.com/mobiustripper42/haul/issues/341) · Added during P2 retro |
| — | Member-data exports and sign-out write audit events | 1 | [#342](https://github.com/mobiustripper42/haul/issues/342) · Closed as not planned · Added during P2 retro |
| — | The audit gate enforces every event is logged | 2 | [#343](https://github.com/mobiustripper42/haul/issues/343) · Closed as not planned · Added during P2 retro |

**Phase 2 total: 115 pts + 2.2b** (2.18 re-pointed from 3 to 5 on 2026-12-03, 2 more; 2.17–2.19's 16 added on 2026-12-03, to 97: the 95 here before had missed 2.7's re-point from 2 to 4; 2.1's 13 re-split as 5 + 8 on 2026-11-10, 2.1c's 3 added; 2.2b unpointed; 2.4's 5 re-split as 5 + 5 + 5 on 2026-11-11)

**Ejection point:** a January week runs end to end — menu out, charges in, pick list ready — with
nobody touching it.

---

## Phase 3: CSA on sale

A member can buy a summer 2027 share and Lenny can see who bought one. Due before January 1, 2027.
Built on the branch `feature/csa-build` (Eric, 2026-11-29).

| # | Task | Points | Notes |
|---|------|--------|-------|
| 3.1 | How a prepaid share sits on subscriptions and the ledger; season fields on products | 5 | [#282](https://github.com/mobiustripper42/haul/issues/282) · **@architect pass.** Decides where the up-front payment is recorded so history and the charge run still read the ledger. Settles whether a season is a product (`docs/SPEC.md` §6.2 reads that way, and the admin's product list assumes it). Must cover: whether a season's sales close at its first pickup (late joins, `docs/FUTURE_IDEAS.md` 2026-10-24); that a bouquet season fits the season fields without code (`docs/FUTURE_IDEAS.md` 2026-11-06); a member holding one product as the main case and both as the rare one (Lenny told Eric most members will hold a share or a Supper Club subscription, not both) |
| 3.2 | Pickup days per product | 5 | [#283](https://github.com/mobiustripper42/haul/issues/283) · `pickupWeek` in `src/pickup-week.ts` takes no product and returns Sunday and Monday. Six files call it: `src/ledger-charge.ts`, both repository adapters, `app/admin/weeks/actions.ts`, `app/admin/weeks/page.tsx`, `app/supper-club/page.tsx`. `src/pickup-week.ts` is a blast-radius trigger. The existing tests hold the Supper Club's weeks unchanged. Unknown: the cutoff arithmetic counts from the week's Sunday (DEC-031) when a product's pickup day is not Sunday |
| 3.3 | Summer 2027 seeded: sizes, prices, cap, season dates | 3 | [#284](https://github.com/mobiustripper42/haul/issues/284) · SQL and seeds only (DEC-007). The production seed "refuses unless `products` is empty" (`db/seed.ts`); that guard becomes per product. **Blocked on Lenny's answers**: size names and prices, the cap and whether it is per season or per size, the first pickup date, the number of weeks and the day sales open. Task 1.1 was pokered 5 and shipped as 3 |
| 3.4 | CSA sales page: info, photos, sizes, sold out | 5 | [#285](https://github.com/mobiustripper42/haul/issues/285) · The size pickers and the sold-out card reuse the Supper Club page's. Photos are new: the app has no `public/` folder and no image under `app/` or `components/`, so this adds the first image component, its lint rule (DEC-024) and where photos are stored. Copy and photos wait on Lenny: the current Wix CSA page's, or new ones |
| 3.5 | Buy a share: account, card, one charge, cap | 8 | [#286](https://github.com/mobiustripper42/haul/issues/286) · Reuses `src/signup.ts`, the charge-then-save-card path (DEC-053) and the cap's reserve, confirm, release. New: the flow's pages for a second product, the one-time consent wording, "you already hold this share", sales not yet open or closed. The stand-in terms already say a share is paid in full and can't be cancelled or refunded (`src/messages/legal-terms.en.ts`, "CSA shares"). **Re-point after 3.1**: if the up-front payment needs its own record, this reads as 13 and splits. Eric expects it to be mostly component reuse |
| 3.6 | Purchase confirmation email | 2 | [#287](https://github.com/mobiustripper42/haul/issues/287) · One template beside the Supper Club's in `src/signup-email.ts`, doubling as the receipt; Spanish by hand (DEC-044). Fold candidate with 3.5. Task 1.6 was a 2 |
| 3.7 | Your share on the account page, for a member with a share only | 5 | [#288](https://github.com/mobiustripper42/haul/issues/288) · The new card: size, season dates, pickup day and place. Split with 3.8 and 3.9 from one row on 2026-11-29: Claude said 8, Eric said 13 |
| 3.8 | The other account pages for a share-only member | 5 | [#289](https://github.com/mobiustripper42/haul/issues/289) · Upcoming weeks, Update your card, Cancel and the header links. Each assumes a Supper Club subscription today (`app/account/subscriber.ts` calls `requireSupperClub`); a share has no weeks until Phase 4 and no cancel. DEC-055's `revisit_if` names this case ("the farm sells a second product"); its notice is `app/account/no-supper-club-notice.tsx` |
| 3.9 | A member holding both products | 3 | [#290](https://github.com/mobiustripper42/haul/issues/290) · Both show on every account page, built plain because it is rare: the design must work for both and is built for one (Eric, 2026-11-29). The second-product half of "A member adds another subscription" (`docs/FUTURE_IDEAS.md` 2026-11-02); a second box of the same product stays on hold |
| 3.10 | Admin per product: the product list, the Supper Club's screens under their product, the header | 8 | [#291](https://github.com/mobiustripper42/haul/issues/291) · One admin per product, and the list of products is how an admin switches (Eric, 2026-11-29: "it might seem goofy with 2 items, but built for expansion"). The product list is the admin's first page, current products on top and ended ones folded under "Past" (`components/ui/disclosure.tsx`). Members, Menus, Weeks and Weekly lists move under their product. The header shows the product's name and only that product's links, which come from what the product has: a share may get a weekly "what's in the box" built on the week's menu, so nothing assumes only the Supper Club has menus. Tapping the name or the farm's name returns to the list. Nothing is stored. A this-week page across products is the "Admin dashboard" idea and stays on hold. Needs a new decision record replacing DEC-056's link list. Seven files under `app/admin/` call `requireSupperClub`: `page.tsx`, `members.csv/route.ts`, `lists/week.ts`, `weeks/calendar.ts`, `menus/actions.ts`, `menus/new/page.tsx`, `members/[subscription]/page.tsx`. Split with 3.11 from "Admin with two products", which read as 13 |
| 3.11 | A season's members: list, CSV, admin member page | 5 | [#292](https://github.com/mobiustripper42/haul/issues/292) · On the admin member page for a share holder, Cancel doesn't apply |
| 3.12 | Member help page, starting with week credits | 3 | [#293](https://github.com/mobiustripper42/haul/issues/293) · `docs/FUTURE_IDEAS.md` 2026-11-12, marked "Wanted (Eric)". One public page of catalog text, laid out like the terms and privacy pages, linked from the account pages. Each answer must match `docs/SPEC.md` §7.2. **Cuttable**: moves to Phase 4 if the deadline is close (Eric) |
| 3.14 | Landing page at `/`, naming both products | 3 | [#98](https://github.com/mobiustripper42/haul/issues/98) · Before 3.13. `app/home-path.ts` sends a signed-out visitor from `/` to the Supper Club until this page takes `/` back. Also the header's links for a member with no subscription (`NO_SUBSCRIPTION_LINKS` in `app/site-header.tsx`), which name the Supper Club and This week's menu only. Pokered 2026-11-29 |
| 3.15 | Navigation and sign-in landings: one matrix for the whole app | 3 | [#267](https://github.com/mobiustripper42/haul/issues/267) · After 3.14, before 3.13. The 3 points are the matrix and Eric's decisions from it; the changes it leads to are a row of their own, pointed then (Eric, 2026-11-29). **Cuttable**: moves to Phase 4 |
| 3.13 | Production: seed the season, Wix link, smoke test, handbook | 3 | [#294](https://github.com/mobiustripper42/haul/issues/294) · After 3.1–3.11, 3.14 and 3.15. Runs 3.3's seed on production, one real purchase refunded by hand in Square, the Wix CSA link, handbook and runbook lines. Tasks 1.9 and 1.10 were 2 each |

**Phase 3 total: 66 pts**

Also labelled `phase:3`, unpointed: the phase's UI polish list, issue
[#234](https://github.com/mobiustripper42/haul/issues/234), pointed at its spec walk.

**Ejection point:** summer shares are on sale at `members.ohiocityfarm.com` and Lenny can see who
bought one.

---

## Phases 4–7 (draft rows, not pokered)

All four are due by May 1, 2027 — every CSA function, ahead of the ~June 1 season start. The rows
are Claude's drafts from the planning chat of 2026-11-29, which Eric accepted as a start. Each
phase is pokered at its start, so the Points cell is `—` and the draft number sits in Notes. See
`docs/SPEC.md` §8, and DEC-062 for the split of the CSA into Phases 3 and 4.

### Phase 4: The CSA through its season

The rest of the CSA, split from Phase 3 at the on-sale line (Eric, 2026-11-29). The phase's name is
Claude's proposal.

| # | Task | Points | Notes |
|---|------|--------|-------|
| 4.1 | Product builder: seasons list, create and edit | — | Draft 8. The farm makes the fall season without the developer (DEC-007) |
| 4.2 | Product builder: sizes, prices and cap | — | Draft 5 |
| 4.3 | Pickup locations | — | Draft 3–8. Depends on Lenny's answer: one location or several, and whether the member chooses |
| 4.4 | Season weeks: enrolled by the run, closed or moved on the admin calendar | — | Draft 8. Touches the charge run. What closing a prepaid week means is decided at spec; waits on 3.1 |
| 4.5 | A share's upcoming weeks, with donate this week | — | Draft 5. `docs/SPEC.md` §6.2: the app records "donate this week" and needs no donation report |
| 4.6 | Season lists: pick list by size, pickup list | — | Draft 5, set when the row still held the member list per season, which is task 3.11 |
| 4.7 | Admin gives a member a credit week | — | Draft 5. `docs/FUTURE_IDEAS.md` 2026-11-18, the one idea ranked HIGH. Approved by Eric. `week_credits.granted_for` must be nullable and `enrolWeek` changes how it picks a credit |
| 4.10 | Admin marks a cancelled member's week credit refunded | — | [#175](https://github.com/mobiustripper42/haul/issues/175) · No draft number; points at its spec walk. Beside 4.7 because both change `week_credits`. Placed here 2026-11-29 (Eric, 2026-11-13: "not for phase 2, but we do need to get this added") |
| 4.8 | Admins edit a member's details | — | Draft 5. `docs/FUTURE_IDEAS.md` 2026-11-28. Eric: needed in Phase 4. An admin's email change needs the same re-verify as a member's own (`docs/SPEC.md` §7.6) |
| 4.9 | Handbook | — | Draft 2 |

Draft total 46–51, plus 4.10. Pending, with no row yet: a weekly "what's in the box" on the week's
menu, which waits on Lenny; and tasks 3.12 and 3.15 if Phase 3 cuts them.

### Phase 5: Delivery

Starts with another pass over `docs/FUTURE_IDEAS.md` (Eric, 2026-11-29).

| # | Task | Points | Notes |
|---|------|--------|-------|
| 5.1 | Member address in account details | — | Draft 3 |
| 5.2 | Geocoding port: fake and real adapter, zone as settings | — | Draft 5. Adapter chosen late (DEC-010) |
| 5.3 | Add delivery to a share: zone check, first week charged, recurring-charge consent | — | Draft 8 |
| 5.4 | Weekly delivery charge on the charge run, with declines | — | Draft 8. @architect. Waits on Lenny's answer: does a delivery go out when its charge is declined |
| 5.5 | Skip a delivery week; switch between pickup and delivery until cutoff | — | Draft 5 |
| 5.6 | Address change re-checks the zone | — | Draft 3 |
| 5.7 | Delivery list CSV: names and addresses per week | — | Draft 3 |
| 5.8 | Handbook | — | Draft 2 |

Draft total 37.

### Phase 6: Pickup check-in

| # | Task | Points | Notes |
|---|------|--------|-------|
| 6.1 | Picked-up record: one tick per box per week, with undo | — | Draft 3 |
| 6.2 | Check-in screen: first letters of the last name, the matches, one big tick | — | Draft 8. Supper Club and shares on the same screen. The iPad uses the mobile design (`docs/SPEC.md` §2) |
| 6.3 | A check-in role, so the iPad isn't signed in as a full admin | — | Draft 3–5 |
| 6.4 | Not-picked-up list at the end of the window | — | Draft 3. Least certain row: Lenny said the farm crew tracks uncollected shares when they pack (`docs/sources/2026-10-24-lenny-answers.md`, answer 7) |
| 6.5 | Handbook | — | Draft 2 |

Draft total 19–21.

### Phase 7: Reports

A placeholder with no rows and no points (Eric, 2026-11-29). Scoped once the farm says which
reports it wants that Square does not already give it. Eric's note: reports as screens may be an
outdated idea; it may be a read-only API or an MCP server that people query for whatever report
they want.

---

## Phases

One row per phase, written by `/retro` at close.

| Phase | Closed | Points | Days | Re-estimated | Net drift |
|-------|--------|--------|------|--------------|-----------|
| 0 | 2026-11-02 | 67 / 27 | 7.6 | 3 | +8 |
| 1 | 2026-11-30 | 135 / 50 | 31.0 | 6 | +8 |
| 2 | 2026-12-06 | 193 / 115 | 26.0 | 5 | +5 |

**Points** is done / planned. **Net drift** is final points minus original estimates; positive means tasks ran bigger than pointed.

---

## Estimation Poker — Standing Disagreements

None unresolved. Disagreements on 2026-10-24/25 were settled by taking the higher number.

---

## Phase Boundary Checklist

At the end of every phase:
1. The gate is green — the one command `/kill-this` runs before every commit
2. Every check the `Proof` slot names for this project passes
3. Run `/retro` — it writes the retrospective entry in `docs/RETROSPECTIVES.md` and the phase row above
4. Return to primary planning chat — review docs against intent

---

## Cuttable Tasks (if behind)

| Task | Why it's cuttable | Move to |
|------|------------------|---------|
| 2.14 | Menus can go out in English with browser translation as the fallback | Phase 3 |
| 2.10 printable list | The pick-list counts are what the kitchen needs; the binder can survive a few weeks | Phase 3 |
| 3.12 | The help page sells no share; the close-week email already tells a member they hold a week credit | Phase 4 |
| 3.15 | The matrix sells no share; each Phase 3 screen still decides its own sign-in landing at spec | Phase 4 |
