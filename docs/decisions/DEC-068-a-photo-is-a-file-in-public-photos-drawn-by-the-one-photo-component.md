---
schema: 1
id: DEC-068
title: "A photo is a file in public/photos, drawn by the one Photo component"
topic: "Interface"
status: "active"
date: "2026-12-03"
ruling: "A photo is a file in public/photos/, drawn by the one Photo component as a plain image element with its alternative text from the catalog. Next's image service is not used."
claims:
  - kind: "file"
    target: "components/ui/photo.tsx"
  - kind: "file"
    target: "eslint.config.mjs"
  - kind: "test"
    target: "app/ui-lint.test.ts"
revisit_if: "A page needs one photo at several sizes, or photos become something an admin uploads."
---

## DEC-068: A photo is a file in public/photos, drawn by the one Photo component

Issue 285, the CSA sales page, the first screen with a photo. The search
`grep -rli --exclude-dir=archive "photo\|image" docs/decisions/` returned nothing, so this is a new
id. 066 and 067 are skipped: they are on `main` and were not on `feature/csa-build` when this was
written.

`Photo` in `components/ui/photo.tsx` is the only place an `<img>` is written: lint refuses a raw one
outside `components/ui/` and names `Photo` in its message, as it does for every other look. A photo
is shown whole, at the file's own proportions, whatever they are: it fills its column's width, its
height follows, and nothing crops it (Eric, 2026-12-05: "sometimes i'm going to upload square photos,
and sometimes they might not be square"). The page imports the file, so the build reads its width
and height and `Photo` puts both on the element: the browser holds the photo's space before the
file arrives. The address the page sends is the build's own copy of the file, under
`/_next/static/media/` with a hash in its name; the file stays in `public/photos/`, where the page
imports it from, and is also served at `/photos/`, which no page uses.

The page's two photos are committed as the files Eric sent, stand-ins until a later issue swaps
them. A browser that can't show a photo's format shows its alternative text in the photo's place.

Honors DEC-024 (one component per look, held by lint), DEC-020 (token utilities only) and DEC-015
(the alternative text is a catalog key).
