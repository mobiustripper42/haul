---
schema: 2
id: DEC-073
title: "An admin page names its product in its address, and its header holds its links"
topic: "Interface"
status: "active"
date: "2026-12-08"
shapes:
  - "docs/SPEC.md §5"
choice: "/admin is the product list; a product's pages are /admin/products/<id>/<section>, their header holding only its sections."
rejected:
  - option: "DEC-056's one list of admin links"
    why: "It was drawn for the Supper Club, and a second product made it wrong."
supersedes:
  - DEC-056
revisit_if: "The farm wants an admin page that spans products, or an admin wants a product's address to survive a rename"
---

## DEC-073: An admin page names its product in its address

DEC-056 gave the Admin interface one list of links, drawn for the Supper Club; a second product made it wrong. This replaces
that list; DEC-056's one interface at a time, its switch and its page-decides rule stand.

`/admin` is the product list: the products that have not ended, ended ones folded under Past. A product's pages sit under
`/admin/products/<id>/`, by id: nothing is stored and no slug is added. Their header holds that product's sections
(`adminSections`), a band under the bar naming it and leading back to the list, and in the drawer its name first. The list
and the Handbook hold Handbook alone, with no band. An unknown product or a section it lacks answers 404 (DEC-060); an old
address is not redirected.

Searched "header" (DEC-043, 047, 050, 055, 056, 057, 059, 060) and "product list|per product" (DEC-026, DEC-056):
this supersedes DEC-056's links.
