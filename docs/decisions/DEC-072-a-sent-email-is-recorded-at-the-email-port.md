---
schema: 1
id: DEC-072
title: "A sent email is recorded at the email port"
topic: "Data model"
status: "active"
date: "2026-12-05"
ruling: "Every email Haul sends writes one email_sent row naming the member, the template and the provider's message id, recorded at the email port so no send can skip it, and never holding the code, subject, body or address."
claims:
  - kind: "file"
    target: "src/record-event.ts"
  - kind: "file"
    target: "src/ports/email.ts"
  - kind: "file"
    target: "src/audit-entry-points-check.ts"
  - kind: "test"
    target: "src/record-event.test.ts"
revisit_if: "A member asks whether an email was delivered and the log cannot say, or a gap is found between Resend's dashboard and the audit log"
---

## DEC-072: A sent email is recorded at the email port

Issue 341. Applies DEC-071 to email and does not change it (see also DEC-071, DEC-010).

- **At the port.** `EmailMessage` carries `memberId` and `template`; a send without them does not compile. `recordingEmail`
  wraps what `getEmail()` returns, so the app, the dev console and both cron routes record. Resend never sees the fields.
- **The row**: `email_sent` on `members` / `{id}`, actor `system:email`, detail `{ template, messageId? }`. An email change's
  code and notice name the member though they go to another address; an admin reminder names the admin.
- **Never the content**: no code, subject, body or address.
- **A failed send records nothing**; the caller sees the same error. **A failed write** is logged as `audit event not
  recorded` and the email stands, through `recordEventAs`.
- **The gate** has `PORT_KINDS`, kinds recorded at a port, counted as claimed; `email_sent` is its only member.
- **Resend is the record of last resort.** The log can miss a sent email (the function dies between Resend's reply and the
  insert), and a row says Resend accepted it, not that it arrived. Look the id up in Resend.
