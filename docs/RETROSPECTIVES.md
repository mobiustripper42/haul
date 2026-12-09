# Haul — Phase Retrospectives

Written by `/retro` at each phase boundary, newest first. Each entry fits on one screen.

---

## Phase 2 — 2026-12-06

**Numbers:** 193 / 115 pts · 26 days · 5 re-estimated, drift +5 · 30 PRs

**What happened:** Phase 2 shipped the weekly loop (calendar, charge run, skip, switch, cancel, card update, menus, weekly lists), then grew with Lenny's December 3 edits, the employee discount and the audit work. Translation and the rehearsal week were cut, and the promo code moved past Phase 3. The host question stayed open until December 4. The cutover and go-live landed December 6.

**Operator:** in the future i wouldn't mind leaving a little more room for "finishing the phase". yesterday it seemed like every issue spawned 2 new issues and we were never going to get done. we pretty much made the deadline, technically 1 week later but not all entirely on me. I don't think i would change anything. plenty of jig workflow improvements were made along the way too, so that's a success. overall a great outcome

**PM read:** The take argues with itself. "I wouldn't change anything" sits next to "every issue spawned two more", and the second is the finding. 58 mid-phase issues means the plan described a minority of the work. The ratio looks better than before (193 against 115 is 1.7x, versus 2.5x and 2.7x), but 27 unpointed issues aren't in it, so real growth is higher. The host question stayed open until December 4. That is the outside-party wait Phase 1's read flagged, and no chase date was ever written. The week late was absorbed by additions, not by finishing. Next phase, put finishing points in the plan as a line item. After the midpoint, any new issue displaces a planned one instead of joining it.

**Unpointed:** #150, #177, #187, #196, #206, #221, #222, #235, #238, #243, #244, #249, #251, #254, #257, #258, #260, #262, #263, #272, #297, #300, #321, #322, #323, #325, #330

---

## Phase 1 — 2026-11-30

**Numbers:** 135 / 50 pts · 31.0 days · 6 re-estimated, drift +8 · 117 PRs (the window runs to 1.9's close today, so it counts most of Phase 2's and 3's merges)

**What happened:** Phase 1 put the Supper Club on sale: signup, card on file and first-week charge, the cap, the admin list, Spanish, production, and today's Square cutover. Twenty-nine issues were added, among them the audit log, nine UI fixes and a six-part test cleanup. Production setup and the Square cutover held the close open three weeks, overlapping Phase 2.

**Operator:** I think it's went great. Hard to recall meant details because it's been on pause for many days. But allowing phase 2 to continue while waiting for server information to filter in was great. And we were one day early

**PM read:** Agree the Phase 2 overlap was the right call, but "one day early" flatters the plan. The close sat three weeks on server details and Square, so other people set its date, and the overlap only hid the wait. The Phase 0 pattern holds. 135 delivered against 50 planned is 2.7x, up from 2.5x, and drift is +8 both times, so the planned rows describe about 37% of what a phase turns into. Read the next estimate as a floor. Next phase, put any task that waits on an outside party into week one with a written chase date, so the close stops depending on someone else's inbox.

**Unpointed:** issues #43–#51 (Phase 0 UI review findings), issue #84 (UI polish)

---

## Phase 0 — 2026-11-02

**Numbers:** 67 / 27 pts · 7.6 days · 3 re-estimated, drift +8 · 22 PRs

**What happened:** Phase 0 shipped the foundation: skeleton, Postgres and CI, i18n, email-code sign-in with a lock, an emailed link and audit events, the admin guard and audit by trigger. Seven tasks were added mid-phase, including Playwright and UI consistency; 0.5 folded into 0.6 and the migration checksum was cut, then reopened for Phase 1. `/build-task` was built alongside.

**Operator:** For a brand new project I think this went exceeding well. We also refined new workflow and I think added UI consistent I'll be able use in future projects too. Scope was maintained, only added when required. I can't think of an improvement right this second

**PM read:** Scope held only in the sense that each addition was argued. Adding 34 points to a 27-point plan means the original plan covered about 40% of what the phase did, so weigh that before the next estimate. "I can't think of an improvement right this second" overlooks one miss on record. Issue #30, the migration checksum, was cut. Then 0.13, the first `/build-task` run with a migration, recorded an empty stub as applied. The stub came from the Lead's own prompt to @test-writer. The checksum would have caught it. Next phase, give any cut that guards the workflow's own tooling a written reopen trigger.

**Unpointed:** issue #8 (0.5, folded into 0.6 and closed as not planned)

**UI review:** 0 fixed before close, 9 filed for Phase 1 (issues #43–#51)
