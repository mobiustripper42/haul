// Issue 97, AC1 sent / on to the Supper Club; issue 98 ends that: signed out, / draws the landing page (AC1, AC4). The unit
// test sees what `Home()` gives: a page, read as its markup, or the target of a redirect, which `redirect` is mocked to throw
// with. That / answers 200 only a real request shows (e2e/home-redirect.spec.ts). Issue 267, AC8 (which ends issue 136's
// AC6c): signed in, of any role, / is the landing too, without its sign-in line, which is read by its catalog line, present
// or absent; signed out, its link carries the page as `returnTo` (AC1). The landing page reads the Supper Club and the
// current season, so each test arranges both, at a time inside the season's reach (./account/share-fixture.ts). The
// page's links are read by where they go, inside `<main>`, since the signed-out header carries the same two (AC5,
// app/site-header.test.ts); never its words.
import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { ROLES, type Role } from "@core/members.js";
import { en } from "@core/messages/en.js";
import { signSession } from "@core/sign-in/session.js";
import { SEASON } from "./account/share-fixture";
import { addSupperClub } from "./admin/subscribers-fixture";
import { emptyRequest } from "./next-headers-fake";
import Home from "./page";
import { attributesOf, screenMarkup } from "./screen-test-helpers";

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
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("./services", () => ({ getRepository: () => services.repo, getSessionSecret: () => services.secret }));

beforeEach(() => {
  // Wednesday, February 3, 2027: the season below is current (`findSeason`), as it is until October 31.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-03T17:00:00.000Z") });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  addSupperClub(services.repo);
  services.repo.addProduct(SEASON);
});

afterEach(() => {
  vi.useRealTimers();
});

async function signInAs(role: Role): Promise<void> {
  const member = await services.repo.createMember({ email: "ada@example.com", role });
  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt }, services.secret);
}

/**
 * What / gives signed out: where it redirects, or the page it draws, rendered. An element whose type is a function, the
 * landing component written as JSX, is called and awaited first, since react-dom/server cannot render an async component.
 */
const signedOut = async (): Promise<{ redirect?: string; html: string }> => {
  let page: unknown;
  try {
    page = await Home();
  } catch (e) {
    const url = (e as { redirectTo?: unknown } | null)?.redirectTo;
    if (typeof url === "string") return { redirect: url, html: "" };
    throw e;
  }
  const drawn: unknown =
    isValidElement<Record<string, unknown>>(page) && typeof page.type === "function"
      ? await (page.type as (props: unknown) => unknown)(page.props)
      : page;
  return { html: renderToStaticMarkup(drawn as ReactElement) };
};

/** What / gives with the session the request carries, signed in or out: `signedOut` reads no session of its own. */
const homeOf = signedOut;

const mainOf = (html: string): string => /<main\b[\s\S]*<\/main>/.exec(html)?.[0] ?? "";
const hrefsOf = (html: string): string[] => attributesOf(html, "a").map((link) => link.href ?? "");
/** Each Card's markup (a Card is a `<section>`). */
const cardsOf = (html: string): string[] => [...html.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/g)].map((match) => match[1] ?? "");

describe("AC1 — signed out, / is the landing page", () => {
  it("AC1: signed out, / draws a page, not a redirect, and its main holds a link to /supper-club and a link to /csa", async () => {
    const { redirect, html } = await signedOut();
    expect(redirect).toBeUndefined();
    expect(hrefsOf(mainOf(html))).toEqual(expect.arrayContaining(["/supper-club", "/csa"]));
  });
});

describe("AC4 — the Supper Club card links to this week's menu", () => {
  it("AC4: signed out, the card on / that links to /supper-club also holds a link to /menu", async () => {
    const { redirect, html } = await signedOut();
    expect(redirect).toBeUndefined();
    const supperClub = cardsOf(mainOf(html)).filter((card) => hrefsOf(card).includes("/supper-club"));
    expect(supperClub).toHaveLength(1);
    expect(hrefsOf(supperClub[0] ?? "")).toContain("/menu");
  });
});

describe("AC8 (issue 267) — signed in, / is the landing, not a redirect", () => {
  /** Whether the landing's main holds its sign-in line, read by its catalog line. */
  const hasSignInLine = (html: string): boolean => screenMarkup(mainOf(html)).includes(en["landing.alreadyMember"]);

  it.each(ROLES)("AC8: signed in with role %s, / draws the landing, not a redirect, without its sign-in line", async (role) => {
    await signInAs(role);
    const { redirect, html } = await homeOf();
    expect(redirect).toBeUndefined();
    expect(hrefsOf(mainOf(html))).toEqual(expect.arrayContaining(["/supper-club", "/csa"]));
    expect(hasSignInLine(html)).toBe(false);
  });

  it("AC8: signed out, / draws its sign-in line", async () => {
    const { redirect, html } = await signedOut();
    expect(redirect).toBeUndefined();
    expect(hasSignInLine(html)).toBe(true);
  });
});

// Issue 267: the landing's sign-in line carries the page as `returnTo`, which `proxy.ts` copies into the request header
// `x-haul-path` (set by hand here). How the query is written is `withReturnTo`'s (app/current-path.test.ts).
describe("AC1 (issue 267) — the landing's sign-in line carries the page", () => {
  it("AC1: signed out, the line's link goes to the sign-in pane with returnTo /", async () => {
    request.current.headers = { "x-haul-path": "/" };
    const { html } = await signedOut();
    const toPane = hrefsOf(mainOf(html))
      .map((href) => new URL(href, "https://members.example.test"))
      .filter((url) => url.pathname === "/supper-club/sign-in")
      .map((url) => url.searchParams.get("returnTo"));
    expect(toPane).toEqual(["/"]);
  });
});
