---
schema: 1
id: DEC-061
title: "The Square member and order import is not built"
topic: "Product rules"
status: "active"
date: "2026-11-29"
ruling: "The app imports no members or orders from Square. A member creates an account when they buy, and signup matches their Square customer by email. A one-time import script is written only if shares sell in the Square store first."
claims:
  - kind: "spec"
    target: "§6.2"
  - kind: "spec"
    target: "§10"
  - kind: "file"
    target: "src/customer-match.ts"
revisit_if: "The farm sells summer 2027 shares in its Square store before the app sells them, or a returning member's email matches no Square customer"
amends_spec:
  - section: "3"
    scope: "nothing is imported from Square; the farm's Square store is no longer the stopgap for summer shares"
  - section: "6.2"
    scope: "no import of existing members or of shares sold in the Square store"
  - section: "8"
    scope: "no Square member and order import, and no card add for imported members"
  - section: "10"
    scope: "the Square member and order import is out of scope"
---

## DEC-061: The Square member and order import is not built

Eric, 2026-11-29. The spec planned an import of the ~300 existing members and of any shares the
farm sold in its Square store before the app could sell them. The app now sells summer 2027 shares
itself from about January 1 (DEC-062), so there is nothing sold elsewhere to bring in.

Last year's members need no import either: each creates an account when they buy. Signup already
links a member to their Square customer by email (§7.3, `src/customer-match.ts`), and buying a
share reuses it (task 3.5).

The backup, if shares do sell in the Square store first, is a one-time import script written then,
not a feature of the app. With no imported members, delivery's "card add for imported members"
goes too.

See also DEC-062 (the CSA in two phases).
