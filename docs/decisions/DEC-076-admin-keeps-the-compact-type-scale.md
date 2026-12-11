---
schema: 2
id: DEC-076
title: "Admin keeps the compact type scale; public and member pages go comfortable"
topic: "Interface"
status: "active"
date: "2026-12-11"
shapes:
  - "docs/BRAND.md ### Type"
choice: "The type scale has two modes: public and member pages are comfortable off a desktop with a mouse, admin stays compact on every screen."
rejected:
  - option: "Raise the small styles everywhere on phones"
    why: "Admin's tables and lists, such as the Members page's email and phone line, are dense on purpose and read weekly by two people who know them."
  - option: "New text styles for public and member pages"
    why: "Hint, field error, badge, field label and eyebrow are each one component on both surfaces, so every use would have to be told which page it is on."
revisit_if: "An admin page is read by members, or Lenny and Michael find the admin text too small on a phone"
---

## DEC-076: Admin keeps the compact type scale; public and member pages go comfortable

Issue 373. Watching someone sign up on a phone, Eric found the 12px hints and 11px labels too small to read
comfortably, made worse by someone else looking at the screen. The same sizes on admin pages read fine: Lenny
and Michael know those pages and they hold dense tables. Platform guidance puts 11–12px at the caption floor,
not a reading size, and a sign-up page is read once, by strangers.

A mode is declared once in the tokens, and admin chooses it in one place, so the shared components need no
prop. A desktop with a mouse is unchanged on every page.

See also DEC-020, the theme built from `tokens.json`.
