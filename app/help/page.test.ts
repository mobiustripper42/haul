// Issue 293: the Help page, `await Help()` rendered through react-dom/server with `next/headers` faked and the
// composition root mocked, as app/admin/handbook/page.test.ts renders the Handbook. As there, the Spanish catalog is
// replaced for this whole file by a stand-in whose every value is its own key in guillemets, reached by faking the
// screen language, so a render shows which keys reach the page and that nothing else does: no date line. How
// LegalPage lays out the blocks and which header it asks for are app/legal-page.test.ts's; the header is faked here,
// and LegalPage is the real one, watched, so the call the page makes can be read. AC2's order of the footer's links
// is app/site-footer.test.ts's; AC3, the tab's title, is app/page-title.test.ts's; AC4 is by hand.
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { HELP_PATH } from "@core/legal-documents.js";
import type { Role } from "@core/members.js";
import { signSession } from "@core/sign-in/session.js";
import { LegalPage } from "../legal-page";
import { emptyRequest } from "../next-headers-fake";
import { textsOf } from "../screen-test-helpers";
import Help from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));
vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("/help has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
const screen = vi.hoisted(() => ({ language: "en" as import("@core/i18n.js").Language }));
vi.mock("../language", async () => {
  const { createTranslator } = await import("@core/i18n.js");
  return {
    getLanguage: async () => screen.language,
    getTranslator: async () => createTranslator(screen.language),
  };
});
vi.mock("../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("../legal-page", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../legal-page")>();
  return { LegalPage: vi.fn(actual.LegalPage) };
});
vi.mock("@core/messages/es.js", async () => {
  const { en } = await import("@core/messages/en.js");
  return { es: Object.fromEntries(Object.keys(en).map((key) => [key, `«${key}»`])) };
});

beforeEach(() => {
  request.current = emptyRequest();
  screen.language = "es";
  services.repo = new InMemoryRepository();
  vi.mocked(LegalPage).mockClear();
});

/** Signs the request in as a new member in `role`. */
const signInAs = async (role: Role) => {
  const member = await services.repo.createMember({ email: "ada@example.com", role });
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
};

const mainOf = (html: string) => /<main\b[\s\S]*<\/main>/.exec(html)?.[0] ?? "";

const render = async () => renderToStaticMarkup(await Help());

describe.each([
  ["signed out", undefined],
  ["signed in as a member", "member"],
  ["signed in as an admin", "admin"],
] as const)("AC1 — %s", (who, role) => {
  beforeEach(async () => {
    if (role !== undefined) await signInAs(role);
  });

  it(`AC1: ${who}, in the stand-in catalog the page shows Help's title and text and nothing else: no date line, no redirect`, async () => {
    expect(textsOf(mainOf(await render()))).toEqual(["«help.title»", "«help.text»"]);
  });
});

describe("AC1 — the Terms layout", () => {
  it("AC1: the page is LegalPage, once, given Help's title and text and no hint", async () => {
    await render();
    expect(vi.mocked(LegalPage)).toHaveBeenCalledTimes(1);
    const [props] = vi.mocked(LegalPage).mock.calls[0] ?? [];
    expect(props).toEqual({ title: "«help.title»", text: "«help.text»" });
  });
});

describe("AC2 — where the footer's link goes", () => {
  it("AC2: HELP_PATH, the address the footer links, is the address this page is served at", () => {
    const app = fileURLToPath(new URL("..", import.meta.url));
    const here = fileURLToPath(new URL(".", import.meta.url));
    expect(HELP_PATH).toBe(`/${relative(app, here).split(sep).join("/")}`);
  });
});
