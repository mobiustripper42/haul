// Issue 140: Edit menu, /admin/menus/<id>, rendered through react-dom/server with `next/headers` faked and the
// composition root mocked, as ../page.test.ts renders the library; `notFound` throws as the real one does, as
// app/admin/members/[subscription]/page.test.ts has it. The form's own markup is ../menu-form.test.ts's and what a
// save does ../actions.test.ts's; which Assigned line shows is ../assigned.test.ts's.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminProductPath } from "@core/admin-paths.js";
import type { Menu } from "@core/menus.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../../../../next-headers-fake";
import { attributesOf, findAll, redirectOf, screenMarkup, textsOf } from "../../../../../screen-test-helpers";
import { SiteHeader } from "../../../../../site-header";
import { addSupperClub, MENUS, SIZES } from "../../../../subscribers-fixture";
import { MenuForm } from "../menu-form";
import { MENU_NAME_FIELD, menuTextField, type MenuFormState } from "../shared";
import EditMenu from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../../../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../../../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../../../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../../../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("Edit menu has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../../../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));

// Wednesday, February 3, 2027, noon in Cleveland: the calendar lists February 7 to April 25.
const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const FEB_14 = "2027-02-14";

let product: ProductWithOptions;
let standard: string;
let vegan: string;
let menu: Menu;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo, { optionTypes: [SIZES, { ...MENUS, menuTexts: true }] });
  const options = product.optionTypes.find((type) => type.name === MENUS.name)?.options ?? [];
  standard = options.find((option) => option.name === "Standard")?.id ?? "no standard";
  vegan = options.find((option) => option.name === "Vegan")?.id ?? "no vegan";
  const admin = await services.repo.createMember({ email: "lenny@example.com", role: "admin" });
  request.current.cookies.ocf_session = signSession({ subjectId: admin.id, expiresAt: new Date(NOW.getTime() + DAY).toISOString() }, services.secret);
  menu = await services.repo.createMenu({ name: "Autumn harvest", texts: { [standard]: "Squash soup\n\nRye bread", [vegan]: "Lentil soup" } });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Issue 291: Edit menu under the product the URL names, /admin/products/<id>/menus/<menu>. */
const pageOf = (id: string, productId = product.id) =>
  (EditMenu as unknown as (props: { params: Promise<{ product: string; menu: string }> }) => ReturnType<typeof EditMenu>)({
    params: Promise.resolve({ product: productId, menu: id }),
  });
const render = async (id: string) => renderToStaticMarkup(await pageOf(id));

/** True when the page was Next's not-found. */
const notFoundOf = async (pending: Promise<unknown>): Promise<boolean> => {
  try {
    await pending;
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) return true;
    throw e;
  }
  return false;
};

/** Each textarea's text, in order. */
const textareaValues = (html: string): string[] => [...screenMarkup(html).matchAll(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/g)].map(([, inner = ""]) => inner);

const linksOf = (html: string) =>
  [...screenMarkup(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
    href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
    text: textsOf(inner).join(" "),
    current: /\baria-current="page"/.test(attrs),
  }));

/** The words of the label for the control with this id. */
const labelOf = (html: string, id: string): string =>
  textsOf(screenMarkup(html).match(new RegExp(`<label\\b[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)</label>`))?.[1] ?? "").join(" ");

describe("Interfaces — a menu the library does not hold is not found", () => {
  it.each([
    ["an unknown id", "00000000-0000-4000-8000-000000000000"],
    ["a string that isn't a UUID", "not-a-uuid"],
  ])("AC5: %s is the not-found page", async (_what, id) => {
    await expect(notFoundOf(pageOf(id))).resolves.toBe(true);
  });
});

// Issue 159: the admin links moved into the header (faked here); the page names itself to it and draws no nav of its own.
describe("AC5 (issue 159) — the header names Menus", () => {
  it('AC5 (issue 159): the page asks for the header with current "admin-menus", and no link on it is marked as the page showing', async () => {
    vi.mocked(SiteHeader).mockClear();
    const links = linksOf(await render(menu.id));
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-menus" }));
    expect(links.filter((link) => link.current)).toEqual([]);
  });
});

describe("AC5 — Edit menu", () => {
  it("AC5: All menus goes back to the library, and the fields hold the menu's name and texts", async () => {
    const html = await render(menu.id);
    const links = linksOf(html);
    // The back link, which is not marked as the page showing; the header (faked) holds the admin links (issue 159).
    expect(links.filter((link) => link.href === adminProductPath(product.id, "menus")).map((link) => link.current)).toEqual([false]);
    expect(attributesOf(html, "input").find((input) => input.name === MENU_NAME_FIELD)?.value).toBe("Autumn harvest");
    expect(textareaValues(html)).toEqual(["Squash soup\n\nRye bread", "Lentil soup"]);
    expect(labelOf(html, `menu-text-${standard}`)).toContain("Standard");
    expect(labelOf(html, `menu-text-${vegan}`)).toContain("Vegan");
  });

  it("AC5: a menu on a week shows the weeks it is on", async () => {
    await services.repo.assignWeekMenu(product.id, FEB_14, menu.id);
    expect(textsOf(await render(menu.id)).join(" ")).toContain("February\u00a014 and\u00a015");
  });

  it("AC5: the form's save is saveMenu for this menu: what it posts replaces this menu and lands on the list with it saved", async () => {
    const [form] = findAll(await pageOf(menu.id), MenuForm);
    const save = form?.props.action as ((state: MenuFormState, formData: FormData) => Promise<MenuFormState>) | undefined;
    expect(save).toBeTypeOf("function");
    const data = new FormData();
    data.set(MENU_NAME_FIELD, "Late autumn");
    data.set(menuTextField(standard), "Pumpkin soup");
    data.set(menuTextField(vegan), "Bean soup");
    await expect(redirectOf(save?.({ name: "", texts: {}, errors: null }, data) ?? Promise.resolve())).resolves.toBe(`${adminProductPath(product.id, "menus")}?saved=${menu.id}`);
    expect(await services.repo.findMenu(menu.id)).toMatchObject({ name: "Late autumn", texts: { [standard]: "Pumpkin soup", [vegan]: "Bean soup" } });
  });

  it("AC7: Duplicate is on the list only: the editor has none", async () => {
    const html = await render(menu.id);
    expect(linksOf(html).filter((link) => link.href.includes("from="))).toEqual([]);
  });
});

// Issue 291: Edit menu reads its product from the URL through requireAdminProduct: one accepted and one refused case.
// Menus are not per product, so a menu opens under any product that has Menus (AC7).
describe("issue 291 — Edit menu under its product", () => {
  it("AC7: a menu opens under another product with Menus: the header gets that product, the fields are its menu options, and All menus goes to its Menus", async () => {
    const lunch = addSupperClub(services.repo, { name: "Lunch Club", optionTypes: [SIZES, { ...MENUS, menuTexts: true, options: [{ name: "Box", priceCents: 0, position: 1 }] }] });
    const box = lunch.optionTypes.find((type) => type.name === MENUS.name)?.options[0]?.id ?? "no box";
    vi.mocked(SiteHeader).mockClear();
    const html = renderToStaticMarkup(await pageOf(menu.id, lunch.id));
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-menus", product: expect.objectContaining({ id: lunch.id }) }));
    expect(labelOf(html, `menu-text-${box}`)).toContain("Box");
    expect(linksOf(html).map((link) => link.href)).toContain(adminProductPath(lunch.id, "menus"));
  });

  it("AC7: under a product with no Menus, a menu the library holds answers 404", async () => {
    const crate = addSupperClub(services.repo, { name: "Crate" });
    await expect(notFoundOf(pageOf(menu.id, crate.id))).resolves.toBe(true);
  });
});
