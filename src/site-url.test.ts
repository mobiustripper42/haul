// Issue 334, AC6: the SITE_URL rule (empty counts as unset; production must be https) has its edge
// cases here, once. getSiteUrl() and next.config.ts only call it: app/services.test.ts's AC17 tests
// and next.config.test.ts's VERCEL_ENV gate are theirs.
import { describe, expect, it } from "vitest";
import { siteUrlProblem } from "./site-url.js";

const namesSiteUrl = expect.stringContaining("SITE_URL");

describe("AC6 (issue 334) — siteUrlProblem", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
  ])("AC6: in production, a SITE_URL that is %s is a problem naming SITE_URL", (_what, url) => {
    expect(siteUrlProblem(url, true)).toEqual(namesSiteUrl);
  });

  it.each([
    ["http", "http://members.ohiocityfarm.com"],
    ["no scheme", "members.ohiocityfarm.com"],
  ])("AC6: in production, a SITE_URL that does not start with https:// (%s) is a problem naming SITE_URL", (_what, url) => {
    expect(siteUrlProblem(url, true)).toEqual(namesSiteUrl);
  });

  it("AC6: in production, an https:// SITE_URL is no problem", () => {
    expect(siteUrlProblem("https://members.ohiocityfarm.com", true)).toBeUndefined();
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["http", "http://localhost:4000"],
  ])("AC6: outside production, a SITE_URL that is %s is no problem", (_what, url) => {
    expect(siteUrlProblem(url, false)).toBeUndefined();
  });
});
