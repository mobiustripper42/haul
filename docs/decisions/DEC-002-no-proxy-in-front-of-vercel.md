---
schema: 2
id: DEC-002
title: "No proxy in front of Vercel"
topic: "Stack & hosting"
status: "draft"
date: "2026-12-06"
shapes:
  - "docs/SPEC.md §4"
choice: "members.ohiocityfarm.com points straight at Vercel, with no proxy in front."
rejected:
  - option: "Cloudflare's proxy in front of Vercel, as muster runs"
    why: "Eric skipped it on 2026-11-14; members. has pointed straight at Vercel since 2026-11-30."
revisit_if: "Members report TLS or connection-closed errors that only happen from home or wifi networks"
---

## DEC-002: No proxy in front of Vercel

Rewritten 2026-12-06 (Eric). It first ruled that Cloudflare's proxy sits in front of the app host.
Eric skipped the proxy on 2026-11-14 and `members.` has pointed straight at Vercel since
2026-11-30; issue 335, to add the proxy, closed 2026-12-05 as not planned and was reopened 2026-12-10; this draft is rewritten in place when it settles.

The proxy came from muster: its production had intermittent `ERR_SSL_PROTOCOL_ERROR` and
`ERR_CONNECTION_CLOSED` failures seen only from real home and wifi networks, and putting Cloudflare's
proxy in front fixed them (muster's `ops/residential-probe/README.md`). That is the failure to watch
for here, and the revisit line names it.

The sign-in rate limit keeps its Cloudflare branch, so a proxy can come back without a code change;
how it reads the client address is in `src/sign-in/client-ip.ts`.
