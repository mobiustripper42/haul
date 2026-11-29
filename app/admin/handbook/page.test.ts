// Issue 147: the admin's handbook, `await AdminHandbook()` rendered through react-dom/server with `next/headers` faked
// and the composition root mocked, as app/legal-page.test.ts renders Terms. As there, the Spanish catalog is replaced
// for this whole file by a stand-in whose every value is its own key in guillemets, reached by faking the screen
// language, so a render shows which keys reach the page. How LegalPage lays out the blocks is app/legal-page.test.ts's
// and src/legal-documents.test.ts's; what the header draws for the page's mark is app/site-header.test.ts's (faked here,
// so what is read is the call the page makes); who counts as an admin is app/session.test.ts's. AC5 is by hand.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Role } from "@core/members.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../next-headers-fake";
import { redirectOf, textsOf } from "../../screen-test-helpers";
import { SiteHeader } from "../../site-header";
import AdminHandbook from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));
vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("/admin/handbook has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
const screen = vi.hoisted(() => ({ language: "en" as import("@core/i18n.js").Language }));
vi.mock("../../language", async () => {
  const { createTranslator } = await import("@core/i18n.js");
  return {
    getLanguage: async () => screen.language,
    getTranslator: async () => createTranslator(screen.language),
  };
});
vi.mock("../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("@core/messages/es.js", async () => {
  const { en } = await import("@core/messages/en.js");
  return { es: Object.fromEntries(Object.keys(en).map((key) => [key, `«${key}»`])) };
});

beforeEach(() => {
  request.current = emptyRequest();
  screen.language = "en";
  services.repo = new InMemoryRepository();
  vi.mocked(SiteHeader).mockClear();
});

/** Signs the request in as a new member in `role`. */
const signInAs = async (role: Role) => {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
};

const mainOf = (html: string) => /<main\b[\s\S]*<\/main>/.exec(html)?.[0] ?? "";

const render = async () => renderToStaticMarkup(await AdminHandbook());

describe("AC2 — only an admin", () => {
  it("AC2: a signed-out visitor goes to /sign-in", async () => {
    await expect(redirectOf(render())).resolves.toBe("/sign-in");
  });

  it("AC2: a signed-in member whose role is not admin goes to /", async () => {
    await signInAs("member");
    await expect(redirectOf(render())).resolves.toBe("/");
  });
});

describe("signed in as an admin", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  it("AC1: in the stand-in catalog the page shows the handbook's title and text, and nothing else: no date line", async () => {
    screen.language = "es";
    expect(textsOf(mainOf(await render()))).toEqual(["«admin.handbook.title»", "«admin.handbook.text»"]);
  });

  it('AC4: the page asks for the header with current "admin-handbook"', async () => {
    await render();
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-handbook" }));
  });
});
