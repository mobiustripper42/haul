// Issue 267: the page's own address, as `proxy.ts` copies it into the request header `x-haul-path`, and the one home for
// `<start>?returnTo=<path>`. `currentPath` is read with `next/headers` faked; the header is set by hand, as `proxy.ts` sets it
// on a real request (e2e/sign-in-landings.spec.ts). `withReturnTo` composes a URL, so its output is asserted whole here, and
// its callers (the guards, the header's Sign in, the landing's sign-in line, the two forms' links) assert the values only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentPath, withReturnTo } from "./current-path";
import { emptyRequest } from "./next-headers-fake";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("./next-headers-fake").RequestState }));
vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("./next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});

beforeEach(() => {
  request.current = emptyRequest();
});

/** An admin product page with a query of two parameters: an unencoded `returnTo` would lose the second. */
const ADMIN_PAGE = "/admin/products/5c000000-0000-4000-8000-000000000267/lists?week=2027-01-03&view=all";

describe("AC1 (issue 267) — currentPath", () => {
  it("AC1: it is the path and query the request's x-haul-path header holds", async () => {
    request.current.headers = { "x-haul-path": "/menu?from=landings" };
    expect(await currentPath()).toBe("/menu?from=landings");
  });
});

describe("AC5 (issue 267) — with no page to name", () => {
  it("AC5: with no x-haul-path header, currentPath() is null", async () => {
    expect(await currentPath()).toBeNull();
  });

  it("AC5: withReturnTo with a null path is the start alone", () => {
    expect(withReturnTo("/sign-in", null)).toBe("/sign-in");
  });
});

describe("AC3 (issue 267) — withReturnTo", () => {
  it("AC3: a path with a two-parameter query is one encoded returnTo value", () => {
    expect(withReturnTo("/sign-in", ADMIN_PAGE)).toBe(
      "/sign-in?returnTo=%2Fadmin%2Fproducts%2F5c000000-0000-4000-8000-000000000267%2Flists%3Fweek%3D2027-01-03%26view%3Dall",
    );
  });
});
