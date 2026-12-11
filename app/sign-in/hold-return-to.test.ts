// Issue 267: the page a sign-in returns to. The sign-in and Create Account forms send it as their hidden `returnTo` field, and
// `holdReturnTo`, called first by the request-code actions, writes it into `ocf_return_to`, the cookie the sales cards already
// hold their page in (app/continue-to-account.ts), which `finishSignIn` lands on. `holdReturnTo`'s own cases are its tests
// below; whether a value leads off the site is `safeReturnTo`'s (src/return-to.test.ts), so one refused value is enough here.
// Then the round trips through the actions, one browser's cookies kept in the faked `next/headers` from the request to the
// code (or the emailed link): the code is read from the email `after` sends, as a person reads it. Where a held page lands
// when none is given is app/sign-in/actions.test.ts's and app/supper-club/actions.test.ts's.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "@core/adapters/fake-email.js";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Member } from "@core/members.js";
import { issueSignInLink } from "@core/sign-in/code.js";
import { requestAccountCode, verifyAccountCode } from "../create-account/actions";
import { requestPaneAccountCode, requestPaneCode, verifyPaneAccountCode, verifyPaneCode } from "../supper-club/actions";
import { emptyRequest } from "../next-headers-fake";
import { redirectOf } from "../screen-test-helpers";
import { requestCode, signInWithLink, verifyCode } from "./actions";
import { holdReturnTo } from "./shared";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  email: undefined as unknown as import("@core/adapters/fake-email.js").FakeEmail,
  secret: "test-session-secret-that-is-long-enough-0123456789",
  siteUrl: "https://members.example.test",
}));
const scheduled = vi.hoisted(() => ({ tasks: [] as unknown[] }));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({
  after: (task: unknown) => {
    scheduled.tasks.push(task);
  },
}));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => services.email,
  getSessionSecret: () => services.secret,
  getSiteUrl: () => services.siteUrl,
}));

// 14:25:30 UTC: 34 min 30 s left in the clock hour the request limit counts in.
const T0 = new Date("2026-10-28T14:25:30.000Z");
const RETURN_TO = "ocf_return_to";
const ADA = "ada@example.com";
const NEWCOMER = "new@example.com";
/** The page a sign-in started from, with its query. */
const PAGE = "/menu?from=landings";
/** A page held by a sales card's sign-in that was left before it ended. */
const PICKS = "/supper-club?size=four&menu=vegan";
/** An admin product page with a query of two parameters. */
const ADMIN_PAGE = "/admin/products/5c000000-0000-4000-8000-000000000267/lists?week=2027-01-03&view=all";
const LINK_TOKEN = "Lk3vQ9_xR2-mN8pT4wY6zA1bC5dE7fG0hJ2kL4nP6qS";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: T0 });
  request.current = emptyRequest();
  request.current.headers = { "x-forwarded-for": "203.0.113.7" };
  scheduled.tasks = [];
  services.repo = new InMemoryRepository();
  services.email = new FakeEmail();
});

afterEach(() => {
  vi.useRealTimers();
});

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};

const setsNamed = (name: string) => request.current.sets.filter((cookie) => cookie.name === name);

/** Runs every callback handed to `after`, in order: the code is stored and emailed. */
async function runScheduled(): Promise<void> {
  for (const task of scheduled.tasks.splice(0)) await (typeof task === "function" ? task() : task);
}

/** The 6-digit code in the last email to `to`, once the work after the response has run. */
async function emailedCode(to: string): Promise<string> {
  await runScheduled();
  const message = services.email.sent.filter((sent) => sent.to === to).at(-1);
  const code = /\b\d{6}\b/.exec(message?.text ?? "")?.[0];
  if (!code) throw new Error(`no code was emailed to ${to}`);
  return code;
}

const member = (role: "member" | "admin" = "member"): Promise<Member> => services.repo.createMember({ email: ADA, role });

describe("holdReturnTo (issue 267)", () => {
  it("AC1: it writes ocf_return_to from the returnTo field, for this site only and out of reach of scripts", async () => {
    await holdReturnTo(form({ returnTo: PAGE }));
    expect(setsNamed(RETURN_TO)).toEqual([expect.objectContaining({ value: PAGE, path: "/", httpOnly: true, sameSite: "lax" })]);
  });

  it("AC6: the page is held for ten minutes", async () => {
    await holdReturnTo(form({ returnTo: PAGE }));
    expect(setsNamed(RETURN_TO).map((cookie) => cookie.maxAge)).toEqual([600]);
  });

  it("AC1: a page held from an earlier, abandoned flow is replaced by the one given", async () => {
    request.current.cookies[RETURN_TO] = PICKS;
    await holdReturnTo(form({ returnTo: PAGE }));
    expect(request.current.cookies[RETURN_TO]).toBe(PAGE);
  });

  it("AC7: a returnTo that leads off the site holds nothing, and a page held before is gone", async () => {
    request.current.cookies[RETURN_TO] = PICKS;
    await holdReturnTo(form({ returnTo: "//evil.com" }));
    expect(setsNamed(RETURN_TO)).toEqual([]);
    expect(RETURN_TO in request.current.cookies && request.current.cookies[RETURN_TO] !== "").toBe(false);
  });

  it.each([
    ["absent", {}],
    ["empty", { returnTo: "" }],
  ])("AC5: with the returnTo field %s it writes nothing and leaves a page held before", async (_what, fields: Record<string, string>) => {
    request.current.cookies[RETURN_TO] = PICKS;
    await holdReturnTo(form(fields));
    expect(setsNamed(RETURN_TO)).toEqual([]);
    expect(request.current.cookies[RETURN_TO]).toBe(PICKS);
  });
});

describe("AC1 (issue 267) — signing in from a page's Sign in lands back on it", () => {
  it.each([
    ["a member", "member"],
    ["an admin", "admin"],
  ] as const)(
    "AC1: %s who asks on the sign-in pane with returnTo, a card's page held from before, lands on the page's path and query",
    async (_who, role) => {
      await member(role);
      request.current.cookies[RETURN_TO] = PICKS;
      expect(await redirectOf(requestPaneCode(form({ email: ADA, returnTo: PAGE })))).toBe("/supper-club/sign-in/code");
      const code = await emailedCode(ADA);
      expect(await redirectOf(verifyPaneCode(form({ code })))).toBe(PAGE);
    },
  );

  it("AC1: a request the limit refuses still holds the page, for the retry", async () => {
    await member();
    for (let i = 0; i < 20; i++) await redirectOf(requestPaneCode(form({ email: ADA })));
    expect(await redirectOf(requestPaneCode(form({ email: ADA, returnTo: PAGE })))).toMatch(/^\/supper-club\/sign-in\?limited=/);
    expect(request.current.cookies[RETURN_TO]).toBe(PAGE);
  });
});

describe("AC3 (issue 267) — a page that needs sign-in is landed on exactly", () => {
  it("AC3: an admin who asks on /sign-in with returnTo an admin page with a two-parameter query lands on it exactly", async () => {
    await member("admin");
    expect(await redirectOf(requestCode(form({ email: ADA, returnTo: ADMIN_PAGE })))).toBe("/sign-in/code");
    const code = await emailedCode(ADA);
    expect(await redirectOf(verifyCode(form({ code })))).toBe(ADMIN_PAGE);
  });
});

// At review the operator rewrote AC4: a new account lands back on the page held only when that page is a product's sales page,
// `/supper-club` or `/csa` with any query, and on `/` from anywhere else; a sign-in still lands on the page held always (AC1 above).
// The held page comes from the header's Sign in `returnTo`, carried by the sign-in pane's Create an account link into the
// details form's hidden field. Where the account flows land with no page held is app/create-account/actions.test.ts's and
// app/supper-club/actions.test.ts's.
describe("AC4 (issue 267) — a new account lands back on the product it started from, or on the landing", () => {
  const details = (returnTo: string, over: Record<string, string> = {}) =>
    form({ firstName: "New", lastName: "Comer", email: NEWCOMER, phone: "216-555-0100", language: "en", returnTo, ...over });

  /** Sends the details in the pane with `returnTo`, then confirms the emailed code: where the new account lands. */
  const createdInThePane = async (returnTo: string): Promise<string | undefined> => {
    expect(await redirectOf(requestPaneAccountCode(details(returnTo)))).toBe("/supper-club/create-account/code");
    const code = await emailedCode(NEWCOMER);
    return redirectOf(verifyPaneAccountCode(form({ code })));
  };

  it("AC4: a new account confirmed in the pane, its details sent with returnTo a page that is not a product's sales page (/menu), lands on /", async () => {
    expect(await createdInThePane(PAGE)).toBe("/");
  });

  it("AC4: a new account confirmed on /create-account, its details sent with returnTo a page that needs sign-in, lands on /", async () => {
    expect(await redirectOf(requestAccountCode(details("/account/weeks")))).toBe("/create-account/code");
    const code = await emailedCode(NEWCOMER);
    expect(await redirectOf(verifyAccountCode(form({ code })))).toBe("/");
  });

  it.each([
    ["the Supper Club's, with its picks", PICKS],
    ["the Supper Club's, with no query", "/supper-club"],
    ["the CSA's, with a query", "/csa?from=landings"],
  ])("AC4: a new account confirmed in the pane, its details sent with returnTo a product's sales page (%s), lands back on it, query included", async (_which, page) => {
    expect(await createdInThePane(page)).toBe(page);
  });

  it.each([
    ["the Supper Club's confirmation", "/supper-club/done"],
    ["the CSA's confirmation", "/csa/done"],
  ])("AC4: a new account confirmed in the pane, its details sent with returnTo a page under a product that is not its sales page (%s), lands on /", async (_which, page) => {
    expect(await createdInThePane(page)).toBe("/");
  });

  it("AC4: details refused before any code is sent still hold the sales page, for the retry", async () => {
    expect(await redirectOf(requestPaneAccountCode(details(PICKS, { email: "not-an-email" })))).toMatch(/^\/supper-club\/create-account\?error=/);
    expect(request.current.cookies[RETURN_TO]).toBe(PICKS);
  });
});

describe("AC6 (issue 267) — the emailed link follows the same rule", () => {
  /** Ada asks on /sign-in with returnTo the page, and her code is stored; then a live link for LINK_TOKEN, with no hold. */
  const askedFromThePage = async (): Promise<void> => {
    const ada = await member();
    await redirectOf(requestCode(form({ email: ADA, returnTo: PAGE })));
    await runScheduled();
    await issueSignInLink(services.repo, ada, { now: new Date(), mintLinkToken: () => LINK_TOKEN, hold: false });
  };

  it("AC6: redeemed in the same browser, the link lands on the page the sign-in started from", async () => {
    await askedFromThePage();
    expect(await redirectOf(signInWithLink(form({ token: LINK_TOKEN })))).toBe(PAGE);
  });

  it("AC6: redeemed in another browser, with no page held, the link lands a member on /account", async () => {
    await askedFromThePage();
    request.current.cookies = {};
    expect(await redirectOf(signInWithLink(form({ token: LINK_TOKEN })))).toBe("/account");
  });
});

describe("AC7 (issue 267) — a returnTo that leads off the site is never followed", () => {
  it("AC7: a member who asks on the sign-in pane with returnTo //evil.com, a card's page held from before, lands on /account", async () => {
    await member();
    request.current.cookies[RETURN_TO] = PICKS;
    await redirectOf(requestPaneCode(form({ email: ADA, returnTo: "//evil.com" })));
    const code = await emailedCode(ADA);
    expect(await redirectOf(verifyPaneCode(form({ code })))).toBe("/account");
  });
});
