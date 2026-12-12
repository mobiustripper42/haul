---
schema: 2
id: DEC-075
title: "A page shows what it can in place and redirects only with a reason"
topic: "Interface"
status: "active"
date: "2026-12-11"
shapes:
  - "docs/SPEC.md §2"
choice: "A page shows what it can in place and redirects only with a reason: a form sent has to land somewhere, and a signed-out person cannot see a signed-in page."
rejected:
  - option: "Send the person to the page that fits their state"
    why: "It lands them somewhere they did not choose, and which page depends on which button they pressed."
revisit_if: "A page needs to send a person away for a reason this rule does not name"
---

## DEC-075: A page shows what it can in place and redirects only with a reason

Issue 267. Three separate tasks each chose a redirect, each tidy alone: issue 136 sent `/` to Your
account, issue 219 sent the Sign in page to Your account, and issues 56 and 286 sent a member who
already held a product to an "already" page. Together they sent a person somewhere they had not
chosen, and the same Sign in landed in three places by the button pressed.

Now `/` stays the landing signed in, an active member or share holder sees an already card in place
on the sales page, and a sign-in lands on the page it started from. A page that needs sign-in still
redirects: a signed-out person cannot see it.

See also archived DEC-055, folded into `docs/SPEC.md` §7.6. DEC-018 holds: `proxy.ts` only copies
the page's address and never decides access.
