// Issue 140: New menu, /admin/menus/new, and Duplicate's /admin/menus/new?from=<menu id>, rendered through
// react-dom/server with `next/headers` faked and the composition root mocked, as ../page.test.ts renders the library.
// Read as its markup, and for the errors only a failed save shows, as the tree it returns: what it gives `MenuForm`.
// The form's own markup is ../menu-form.test.ts's; what a save does is ../actions.test.ts's. Issue 321: the page gives
// the form every kind, in kind order (`listDishKinds`), and the meals (`mealRoles`); the in-memory repository starts with
// the five kinds, and a sixth is added through its `addDishKind` seam.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminProductPath } from "@core/admin-paths.js";
import type { DishKind, Menu } from "@core/menus.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../../../../next-headers-fake";
import { attributesOf, findAll, redirectOf, screenMarkup, textsOf } from "../../../../../screen-test-helpers";
import { SiteHeader } from "../../../../../site-header";
import { addSupperClub, MENUS, SIZES } from "../../../../subscribers-fixture";
import { MenuForm } from "../menu-form";
import { dishField, MENU_NAME_FIELD, swapField, type MenuFormState } from "../shared";
import NewMenu from "./page";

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
    throw new Error("New menu has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../../../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));

const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;

let product: ProductWithOptions;

const setUp = (menuOptions = MENUS.options) => {
  product = addSupperClub(services.repo, { optionTypes: [SIZES, { ...MENUS, menuTexts: true, options: menuOptions }] });
};

/** The menu options' ids, by name. */
const idOf = (name: string): string => product.optionTypes.find((type) => type.name === MENUS.name)?.options.find((option) => option.name === name)?.id ?? `no ${name}`;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  const admin = await services.repo.createMember({ email: "lenny@example.com", role: "admin" });
  request.current.cookies.ocf_session = signSession({ subjectId: admin.id, expiresAt: new Date(NOW.getTime() + DAY).toISOString() }, services.secret);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Issue 291: New menu under the product the URL names, /admin/products/<id>/menus/new. */
const pageOf = (query: Record<string, string> = {}, productId = product.id) =>
  (NewMenu as unknown as (props: { params: Promise<{ product: string }>; searchParams: Promise<Record<string, string>> }) => ReturnType<typeof NewMenu>)({
    params: Promise.resolve({ product: productId }),
    searchParams: Promise.resolve(query),
  });
const render = async (query: Record<string, string> = {}) => renderToStaticMarkup(await pageOf(query));

const nameValue = (html: string) => attributesOf(html, "input").find((input) => input.name === MENU_NAME_FIELD)?.value ?? "";

/** Every input but the name: its name and the value it holds, in order. */
const fields = (html: string): { name: string; value: string }[] =>
  attributesOf(html, "input")
    .filter((input) => input.name !== MENU_NAME_FIELD)
    .map((input) => ({ name: input.name ?? "", value: input.value ?? "" }));

/**
 * The fields the form should hold for `kinds`, in kind order: each kind's dish, then its swap for each of `later`, with
 * the values `values` gives by field name, "" for the rest.
 */
const expectedFields = (kinds: DishKind[], later: string[], values: Record<string, string> = {}): { name: string; value: string }[] =>
  kinds.flatMap((kind) => [dishField(kind.id), ...later.map((meal) => swapField(kind.id, idOf(meal)))].map((name) => ({ name, value: values[name] ?? "" })));

const linksOf = (html: string) =>
  [...screenMarkup(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
    href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
    text: textsOf(inner).join(" "),
    current: /\baria-current="page"/.test(attrs),
  }));

/** The words of the label for the input posting as `name`. */
const labelOf = (html: string, name: string): string => {
  const id = attributesOf(html, "input").find((input) => input.name === name)?.id ?? "no id";
  return textsOf(screenMarkup(html).match(new RegExp(`<label\\b[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)</label>`))?.[1] ?? "").join(" ");
};

const EMPTY: MenuFormState = { name: "", dishes: {}, swaps: {}, errors: null };

/** The form as the browser posts it: a name and the first kind's dish. */
const filled = async (): Promise<FormData> => {
  const [kind] = await services.repo.listDishKinds();
  const data = new FormData();
  data.set(MENU_NAME_FIELD, "Autumn harvest");
  data.set(dishField(kind?.id ?? "no kind"), "Squash soup");
  return data;
};

/** Squash soup, swapped for Lentil soup for Vegan, and Barley salad for both. */
const autumn = async (): Promise<Menu> => {
  const [protein, , , salad] = await services.repo.listDishKinds();
  return services.repo.createMenu({
    name: "Autumn harvest",
    dishes: [
      { kindId: protein?.id ?? "no protein", name: "Squash soup", swaps: { [idOf("Vegan")]: "Lentil soup" } },
      { kindId: salad?.id ?? "no salad", name: "Barley salad", swaps: {} },
    ],
  });
};

describe("AC4 — New menu", () => {
  it("AC4: All menus goes back to the library", async () => {
    setUp();
    const links = linksOf(await render());
    // The back link, which is not marked as the page showing; the header (faked) holds the admin links (issue 159).
    expect(links.filter((link) => link.href === adminProductPath(product.id, "menus")).map((link) => link.current)).toEqual([false]);
  });

  // Issue 159: the admin links moved into the header (faked here); the page names itself to it and draws no nav of its own.
  it('AC5 (issue 159): the page asks for the header with current "admin-menus", and no link on it is marked as the page showing', async () => {
    setUp();
    vi.mocked(SiteHeader).mockClear();
    const links = linksOf(await render());
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-menus" }));
    expect(links.filter((link) => link.current)).toEqual([]);
  });

  it("AC1 (issue 321): an empty name, then for each of the five kinds, in kind order, an empty dish field and an empty swap field for Vegan", async () => {
    setUp();
    const html = await render();
    const kinds = await services.repo.listDishKinds();
    expect(nameValue(html)).toBe("");
    expect(fields(html)).toHaveLength(10);
    expect(fields(html)).toEqual(expectedFields(kinds, ["Vegan"]));
  });

  it("AC1 (issue 321): the dish field is labelled with the first meal, Standard, and the swap field's label names Vegan", async () => {
    setUp();
    const html = await render();
    const [kind] = await services.repo.listDishKinds();
    expect(labelOf(html, dishField(kind?.id ?? "no kind"))).toBe("Standard");
    expect(labelOf(html, swapField(kind?.id ?? "no kind", idOf("Vegan")))).toContain("Vegan");
  });

  it("AC9 (issue 321): a sixth kind added by SQL is a sixth block, last, with no code change", async () => {
    setUp();
    const dessert = services.repo.addDishKind({ name: "Dessert", position: 6 });
    const html = await render();
    expect(fields(html)).toHaveLength(12);
    expect(fields(html).slice(-2)).toEqual(expectedFields([dessert], ["Vegan"]));
    expect(textsOf(html)).toContain("Dessert");
  });

  it("AC9 (issue 321): a third option on the menu option type gives each block a second swap field, with no code change", async () => {
    setUp([...MENUS.options, { name: "Spicy", priceCents: 0, position: 3 }]);
    const html = await render();
    expect(fields(html)).toHaveLength(15);
    expect(fields(html)).toEqual(expectedFields(await services.repo.listDishKinds(), ["Vegan", "Spicy"]));
  });

  it("AC4: the form posts to createMenu", async () => {
    setUp();
    const [form, ...others] = findAll(await pageOf(), MenuForm);
    expect(others).toEqual([]);
    // Issue 291: the action is createMenu bound to the product, so it is called, not compared: it saves and lands on the
    // product's Menus with the new menu saved.
    const create = form?.props.action as ((state: MenuFormState, formData: FormData) => Promise<MenuFormState>) | undefined;
    const url = await redirectOf(create?.(EMPTY, await filled()) ?? Promise.resolve());
    const [saved] = await services.repo.listMenus();
    expect(url).toBe(`${adminProductPath(product.id, "menus")}?saved=${saved?.id}`);
  });

  it("AC4: New menu has no Assigned line: a menu not yet saved is on no week", async () => {
    setUp();
    const [form] = findAll(await pageOf(), MenuForm);
    expect(form).toBeDefined();
    expect(form?.props.assigned).toBeUndefined();
  });
});

describe("AC7 — Duplicate", () => {
  it("AC4 (issue 321): ?from=<menu id> opens New menu holding the menu's name with the copy mark added, and every dish and swap", async () => {
    setUp();
    const original = await autumn();
    const html = await render({ from: original.id });
    // The name is the original's with the copy mark added: it holds the original's and is not it.
    expect(nameValue(html)).toContain(original.name);
    expect(nameValue(html)).not.toBe(original.name);
    const [protein, salad] = original.dishes;
    const kinds = await services.repo.listDishKinds();
    expect(fields(html)).toHaveLength(10);
    expect(fields(html)).toEqual(
      expectedFields(kinds, ["Vegan"], {
        [dishField(protein?.kindId ?? "no protein")]: "Squash soup",
        [swapField(protein?.kindId ?? "no protein", idOf("Vegan"))]: "Lentil soup",
        [dishField(salad?.kindId ?? "no salad")]: "Barley salad",
      }),
    );
  });

  it("AC7: opening it writes nothing: the library holds the original alone", async () => {
    setUp();
    const original = await autumn();
    await render({ from: original.id });
    expect(await services.repo.listMenus()).toEqual([original]);
  });

  it.each([
    ["an unknown id", "00000000-0000-4000-8000-000000000000"],
    ["a string that isn't a UUID", "not-a-uuid"],
  ])("AC7: ?from= %s opens New menu empty", async (_what, from) => {
    setUp();
    await autumn();
    const html = await render({ from });
    expect(nameValue(html)).toBe("");
    expect(fields(html)).toHaveLength(10);
    expect(fields(html).map((field) => field.value)).toEqual(Array(10).fill(""));
  });
});

// Issue 291: New menu reads its product from the URL through requireAdminProduct: one accepted and one refused case.
describe("issue 291 — New menu under its product", () => {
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

  it("AC5: under another product with Menus, the fields are that product's meals, the header gets that product, and All menus goes to its Menus", async () => {
    setUp();
    const lunch = addSupperClub(services.repo, { name: "Lunch Club", optionTypes: [SIZES, { ...MENUS, menuTexts: true, options: [{ name: "Box", priceCents: 0, position: 1 }] }] });
    vi.mocked(SiteHeader).mockClear();
    const html = renderToStaticMarkup(await pageOf({}, lunch.id));
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-menus", product: expect.objectContaining({ id: lunch.id }) }));
    // Lunch Club's one meal, Box, owns each dish, so there is no swap field: a dish field per kind, labelled Box.
    const kinds = await services.repo.listDishKinds();
    expect(fields(html)).toEqual(expectedFields(kinds, []));
    expect(labelOf(html, dishField(kinds[0]?.id ?? "no kind"))).toBe("Box");
    expect(linksOf(html).map((link) => link.href)).toContain(adminProductPath(lunch.id, "menus"));
  });

  it("AC7: a product with no Menus answers 404", async () => {
    setUp();
    const crate = addSupperClub(services.repo, { name: "Crate" });
    await expect(notFoundOf(pageOf({}, crate.id))).resolves.toBe(true);
  });
});
