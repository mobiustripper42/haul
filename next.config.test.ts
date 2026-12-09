// Issue 31, AC3: the e2e server builds into its own directory, so it holds its own dev lock and
// starts beside `npm run dev`. Each test loads the config afresh after stubbing E2E.
import type { NextConfig } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SECURITY_HEADERS } from "./next.config";

async function load(e2e: string | undefined): Promise<NextConfig> {
  vi.stubEnv("E2E", e2e);
  vi.resetModules();
  return (await import("./next.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("AC3 — distDir follows E2E", () => {
  it("AC3: with E2E=1, distDir is .next-e2e", async () => {
    expect((await load("1")).distDir).toBe(".next-e2e");
  });

  it("AC3: without E2E, distDir is not set", async () => {
    expect((await load(undefined)).distDir).toBeUndefined();
  });

  // Issue 334: each load makes its own headers function, and functions compare by identity, so the
  // two headers functions are compared by what they return.
  it("AC3: with E2E=1, the rest of the config is what it is without E2E", async () => {
    const { headers: plainHeaders, ...plain } = await load(undefined);
    const { headers: e2eHeaders, ...e2e } = await load("1");
    expect(e2e).toEqual({ ...plain, distDir: ".next-e2e" });
    expect(await e2eHeaders?.()).toEqual(await plainHeaders?.());
  });
});

// Issue 334, AC4: every response carries the four hardening headers, and nothing else of the kind:
// no Content-Security-Policy, no HSTS preload.
describe("AC4 (issue 334) — security headers", () => {
  const byKey = (headers: { key: string; value: string }[]) => [...headers].sort((a, b) => a.key.localeCompare(b.key));

  it("AC4: SECURITY_HEADERS is exactly the four headers", () => {
    expect(byKey(SECURITY_HEADERS)).toEqual(
      byKey([
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      ]),
    );
  });

  it("AC4: headers() gives every path SECURITY_HEADERS, in one entry", async () => {
    const config = await load(undefined);
    const { SECURITY_HEADERS: loaded } = await import("./next.config");
    expect(await config.headers?.()).toEqual([{ source: "/:path*", headers: loaded }]);
  });
});

// Issue 334, AC6: a Vercel production build stops on a bad SITE_URL. The rule's edge cases are
// src/site-url.test.ts's; here, the VERCEL_ENV gate in front of it.
async function loadOn(vercelEnv: string | undefined, siteUrl: string | undefined): Promise<NextConfig> {
  vi.stubEnv("VERCEL_ENV", vercelEnv);
  vi.stubEnv("SITE_URL", siteUrl);
  return load(undefined);
}

describe("AC6 (issue 334) — the config refuses a bad SITE_URL on a Vercel production build", () => {
  it("AC6: with VERCEL_ENV production and an http:// SITE_URL, loading throws an error naming SITE_URL", async () => {
    await expect(loadOn("production", "http://members.ohiocityfarm.com")).rejects.toThrow("SITE_URL");
  });

  it("AC6: with VERCEL_ENV production and an https:// SITE_URL, the config loads", async () => {
    expect(await loadOn("production", "https://members.ohiocityfarm.com")).toBeDefined();
  });

  it.each([
    ["unset", undefined],
    ["preview", "preview"],
  ])("AC6: with VERCEL_ENV %s and no SITE_URL, the config loads", async (_what, vercelEnv) => {
    expect(await loadOn(vercelEnv, undefined)).toBeDefined();
  });
});
