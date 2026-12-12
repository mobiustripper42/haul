// Issue 9, AC30: getSignedInMember, reading ocf_session with `next/headers` faked and the
// composition root mocked, so a test can tell whether the repository was reached at all.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "./next-headers-fake";
import { redirectOf } from "./screen-test-helpers";
import { getRepository } from "./services";
import { getSignedInMember, requireAdmin, requireMember } from "./session";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("./next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("./next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("./screen-test-helpers")).throwingRedirect }));
vi.mock("./services", () => ({
  getRepository: vi.fn(() => services.repo),
  getEmail: vi.fn(() => {
    throw new Error("getSignedInMember has no reason to send email");
  }),
  getSessionSecret: () => services.secret,
}));

const DAY = 24 * 60 * 60_000;
const tokenFor = (subjectId: string, expiresAt: Date, secret = services.secret): string =>
  signSession({ subjectId, expiresAt: expiresAt.toISOString() }, secret);

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  vi.mocked(getRepository).mockClear();
});

describe("AC30 (issue 9) — getSignedInMember", () => {
  it("AC30: with no ocf_session cookie it returns null without calling getRepository()", async () => {
    expect(await getSignedInMember()).toBeNull();
    expect(vi.mocked(getRepository)).not.toHaveBeenCalled();
  });

  it.each([
    ["a token that is not a token", (id: string) => `not-a-token-for-${id}`],
    ["a token signed with another secret", (id: string) => tokenFor(id, new Date(Date.now() + DAY), "another-secret-that-is-long-enough-0123456789")],
    ["an expired token", (id: string) => tokenFor(id, new Date(Date.now() - 1000))],
  ])("AC30: with %s it returns null", async (_what, token) => {
    const ada = await services.repo.createMember({ email: "ada@example.com" });
    request.current.cookies = { ocf_session: token(ada.id) };
    expect(await getSignedInMember()).toBeNull();
  });

  it("AC30: with a valid token whose member no longer exists it returns null", async () => {
    request.current.cookies = { ocf_session: tokenFor("00000000-0000-4000-8000-000000000000", new Date(Date.now() + DAY)) };
    expect(await getSignedInMember()).toBeNull();
  });

  it("AC30: with a valid token it returns the member", async () => {
    const ada = await services.repo.createMember({ email: "ada@example.com", language: "es" });
    request.current.cookies = { ocf_session: tokenFor(ada.id, new Date(Date.now() + DAY)) };
    expect(await getSignedInMember()).toEqual(ada);
  });
});

// Issue 10: requireAdmin, through the same faked cookie and mocked composition root.
describe("AC3 (issue 10) — requireAdmin, signed out", () => {
  it("AC3: with no ocf_session cookie it redirects to /sign-in", async () => {
    await expect(redirectOf(requireAdmin())).resolves.toBe("/sign-in");
  });
});

describe("AC4 (issue 10) — requireAdmin, a session that does not hold", () => {
  it.each([
    ["an expired token", (id: string) => tokenFor(id, new Date(Date.now() - 1000))],
    ["a token signed with another secret", (id: string) => tokenFor(id, new Date(Date.now() + DAY), "another-secret-that-is-long-enough-0123456789")],
    ["a token that is not a token", (id: string) => `not-a-token-for-${id}`],
  ])("AC4: for an admin, with %s it redirects to /sign-in", async (_what, token) => {
    const admin = await services.repo.createMember({ email: "lenny@example.com", role: "admin" });
    request.current.cookies = { ocf_session: token(admin.id) };
    await expect(redirectOf(requireAdmin())).resolves.toBe("/sign-in");
  });

  it("AC4: with a valid token whose member no longer exists it redirects to /sign-in", async () => {
    request.current.cookies = { ocf_session: tokenFor("00000000-0000-4000-8000-000000000000", new Date(Date.now() + DAY)) };
    await expect(redirectOf(requireAdmin())).resolves.toBe("/sign-in");
  });
});

describe("AC5 (issue 10) — requireAdmin, signed in as a member", () => {
  it.each([
    ["no role given", { email: "eric@example.com" }],
    ['role "member"', { email: "eric@example.com", role: "member" as const }],
  ])("AC5: for a member created with %s it redirects to /", async (_what, input) => {
    const member = await services.repo.createMember(input);
    request.current.cookies = { ocf_session: tokenFor(member.id, new Date(Date.now() + DAY)) };
    await expect(redirectOf(requireAdmin())).resolves.toBe("/");
  });
});

describe("AC6 (issue 10) — requireAdmin, signed in as an admin", () => {
  it("AC6: returns the signed-in admin", async () => {
    const admin = await services.repo.createMember({ email: "lenny@example.com", role: "admin" });
    request.current.cookies = { ocf_session: tokenFor(admin.id, new Date(Date.now() + DAY)) };
    expect(await requireAdmin()).toEqual(admin);
  });
});

// Issue 136: requireMember, beside requireAdmin and through the same faked cookie. Which sessions hold is
// getSignedInMember's (AC30 above), so signed out is read here once.
describe("AC1 (issue 136) — requireMember", () => {
  it("AC1: with no ocf_session cookie it redirects to /sign-in", async () => {
    await expect(redirectOf(requireMember())).resolves.toBe("/sign-in");
  });

  it.each(["member", "admin"] as const)("AC1: signed in with role %s it returns the signed-in member", async (role) => {
    const member = await services.repo.createMember({ email: "ada@example.com", role });
    request.current.cookies = { ocf_session: tokenFor(member.id, new Date(Date.now() + DAY)) };
    expect(await requireMember()).toEqual(member);
  });
});

// Issue 267: a signed-out person is sent to /sign-in holding the page they opened, which `proxy.ts` copies into the request
// header `x-haul-path` (set by hand here). The cases above send no header, so they still go to /sign-in alone; how the
// query is written is `withReturnTo`'s (app/current-path.test.ts), so here the redirect is read for its values.
describe("AC3 (issue 267) — a guard sends a signed-out person to /sign-in with the page they opened", () => {
  /** The redirect's path and its `returnTo`, read back from the query. */
  const sentTo = (to: string) => {
    const url = new URL(to, "https://members.example.test");
    return { path: url.pathname, returnTo: url.searchParams.get("returnTo") };
  };

  it("AC3: requireMember on /account/weeks sends a signed-out person to /sign-in with returnTo /account/weeks", async () => {
    request.current.headers = { "x-haul-path": "/account/weeks" };
    expect(sentTo(await redirectOf(requireMember()))).toEqual({ path: "/sign-in", returnTo: "/account/weeks" });
  });

  it("AC3: requireAdmin on an admin product page with a two-parameter query sends a signed-out person to /sign-in with returnTo holding that path and query exactly", async () => {
    const page = "/admin/products/5c000000-0000-4000-8000-000000000267/lists?week=2027-01-03&view=all";
    request.current.headers = { "x-haul-path": page };
    expect(sentTo(await redirectOf(requireAdmin()))).toEqual({ path: "/sign-in", returnTo: page });
  });
});
