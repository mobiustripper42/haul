// Issue 334, AC2: robots.txt is an allow-list. Everything is disallowed but the four public pages,
// named by their path constants, so a renamed route cannot drop out unnoticed. Each is end-anchored
// with `$`, because an Allow matches by prefix: bare /menu would also open /menu-emails/….
import { PRIVACY_PATH, TERMS_PATH } from "@core/legal-documents.js";
import { describe, expect, it } from "vitest";
import { MENU_PATH, PREVIEW_IMAGE } from "./paths";
import robots from "./robots";
import { SUPPER_CLUB_PATH } from "./supper-club/paths";

// A rule's fields may be a value or a list of them; both say the same thing to a crawler.
const list = (value: string | string[] | undefined): string[] => (value === undefined ? [] : [value].flat());

describe("AC2 (issue 334) — robots", () => {
  it("AC2: one rule, for user agent *, disallows / and allows exactly the four public pages and the preview image, end-anchored", () => {
    const rules = [robots().rules].flat();
    expect(rules).toHaveLength(1);
    const [rule] = rules;
    expect(list(rule?.userAgent)).toEqual(["*"]);
    expect(list(rule?.disallow)).toEqual(["/"]);
    const anchored = [SUPPER_CLUB_PATH, MENU_PATH, TERMS_PATH, PRIVACY_PATH, PREVIEW_IMAGE.path].map((path) => `${path}$`);
    expect(list(rule?.allow).sort()).toEqual(anchored.sort());
  });
});

// Issue 339, AC4: a preview bot that obeys robots.txt may fetch the crop, and only the crop: the
// original photo stays behind `Disallow: /`. An Allow matches as a crawler matches it: by prefix, with
// `*` any run of characters and a final `$` anchoring the end.
const allows = (pattern: string, path: string): boolean => {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
};

describe("AC4 — robots opens the preview image to crawlers", () => {
  it("AC4: allow holds /photos/supper-club-week-1-preview.jpg$, and /photos/supper-club-week-1.jpg is not allowed", () => {
    const allow = [robots().rules].flat().flatMap((rule) => list(rule.allow));
    expect(allow).toContain("/photos/supper-club-week-1-preview.jpg$");
    expect(allow.filter((pattern) => allows(pattern, "/photos/supper-club-week-1.jpg"))).toEqual([]);
  });
});
