// Issue 140: New menu's and Edit menu's server actions, through an InMemoryRepository with `next/headers` faked and
// `redirect` throwing as the real one does, as app/admin/weeks/actions.test.ts drives the weeks screen's. What a save
// may hold is checkMenu's (src/menus.test.ts); what is stored is the repository contract's (src/adapters/menu-contract.ts).
// These hold what each action does with them: which fields it reads, what a failed save hands back, what a good one
// stores, where the admin lands, and that it writes as the admin. Issue 321: a menu is a dish per kind with a swap per
// later meal; the in-memory repository starts with the five kinds, and the product's meals are Standard then Vegan.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminProductPath } from "@core/admin-paths.js";
import type { Role } from "@core/members.js";
import type { DishKind, Menu, MenuErrors } from "@core/menus.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../../../next-headers-fake";
import { redirectOf } from "../../../../screen-test-helpers";
import { addSupperClub, MENUS, SIZES } from "../../../subscribers-fixture";
import { createMenu, saveMenu } from "./actions";
import { dishField, MENU_NAME_FIELD, swapField, type MenuFormState } from "./shared";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the menu actions send no email");
  },
  getSessionSecret: () => services.secret,
}));

const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const FEB_14 = "2027-02-14";
const BEFORE: MenuFormState = { name: "", dishes: {}, swaps: {}, errors: null };

let product: ProductWithOptions;
let standard: string;
let vegan: string;
let kinds: DishKind[];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo, { optionTypes: [SIZES, { ...MENUS, menuTexts: true }] });
  const options = product.optionTypes.find((type) => type.name === MENUS.name)?.options ?? [];
  standard = options.find((option) => option.name === "Standard")?.id ?? "no standard";
  vegan = options.find((option) => option.name === "Vegan")?.id ?? "no vegan";
  kinds = await services.repo.listDishKinds();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function signInAs(role: Role): Promise<string> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
  return member.id;
}

const kindId = (at: number): string => kinds[at]?.id ?? `no kind ${at}`;

/** What is typed in each block, by the kind's place in kind order: its dish and its Vegan swap. */
type Blocks = Record<number, { dish?: string; vegan?: string }>;

/** The form as the browser posts it: the name, then every kind's dish field and Vegan swap field, "" where nothing is typed. */
const form = (name: string, blocks: Blocks = {}): FormData => {
  const data = new FormData();
  data.set(MENU_NAME_FIELD, name);
  kinds.forEach((kind, at) => {
    data.set(dishField(kind.id), blocks[at]?.dish ?? "");
    data.set(swapField(kind.id, vegan), blocks[at]?.vegan ?? "");
  });
  return data;
};

/** The state a failed save hands back: the name, and every kind's dish and Vegan swap as posted, "" where nothing was. */
const typed = (name: string, blocks: Blocks, errors: MenuFormState["errors"]): MenuFormState => ({
  name,
  dishes: Object.fromEntries(kinds.map((kind, at) => [kind.id, blocks[at]?.dish ?? ""])),
  swaps: Object.fromEntries(kinds.map((kind, at) => [kind.id, { [vegan]: blocks[at]?.vegan ?? "" }])),
  errors,
});

/** A dish as the library reads it back: the kind at `at`, its name, the dish and its swaps. */
const stored = (at: number, name: string, swaps: Record<string, string> = {}) => ({ kindId: kindId(at), kind: kinds[at]?.name ?? `no kind ${at}`, name, swaps });

/** Squash soup, swapped for Lentil soup for Vegan; Rye bread for both. */
const GOOD = () => form("Autumn harvest", { 0: { dish: "Squash soup", vegan: "Lentil soup" }, 1: { dish: "Rye bread" } });
const GOOD_DISHES = () => [stored(0, "Squash soup", { [vegan]: "Lentil soup" }), stored(1, "Rye bread")];

/** A redirect's path and query, so a test does not depend on the order the parameters are written in. */
const landing = (url: string) => {
  const parsed = new URL(url, "http://haul.test");
  return { path: parsed.pathname, query: Object.fromEntries(parsed.searchParams) };
};

const library = () => services.repo.listMenus();

/** A menu already in the library, made through the repository: Squash soup swapped for Lentil soup, and a Vegetable Side. */
const autumn = (): Promise<Menu> =>
  services.repo.createMenu({
    name: "Autumn harvest",
    dishes: [
      { kindId: kindId(0), name: "Squash soup", swaps: { [vegan]: "Lentil soup" } },
      { kindId: kindId(2), name: "Roast carrots", swaps: {} },
    ],
  });

describe("AC4 — createMenu", () => {
  it("AC4: a name and the dishes are a menu in the library, and the admin is back on the list with it saved", async () => {
    await signInAs("admin");
    const url = await redirectOf(createMenu(product.id, BEFORE, GOOD()));
    const menus = await library();
    expect(menus).toEqual([expect.objectContaining({ name: "Autumn harvest", dishes: GOOD_DISHES() })]);
    expect(landing(url)).toEqual({ path: adminProductPath(product.id, "menus"), query: { saved: menus[0]?.id } });
  });

  it("AC4: no name hands back the name's error, with what was typed, and writes nothing", async () => {
    await signInAs("admin");
    const blocks = { 0: { dish: "Squash soup", vegan: "Lentil soup" } };
    const state = await createMenu(product.id, BEFORE, form("   ", blocks));
    expect(state).toEqual(typed("   ", blocks, { name: "required", dishes: {}, swaps: {} }));
    expect(await library()).toEqual([]);
  });
});

describe("AC2 (issue 321) — what a save stores", () => {
  it("AC2 (issue 321): each kind's dish and each swap are stored trimmed, a blank or all-spaces field stores nothing, and the name is trimmed", async () => {
    await signInAs("admin");
    const blocks = { 0: { dish: "  Squash soup ", vegan: " Lentil soup  " }, 1: { dish: "Rye bread", vegan: "   " }, 2: { dish: "   " }, 4: { dish: "\tPotato soup\n" } };
    await redirectOf(createMenu(product.id, BEFORE, form("  Autumn harvest ", blocks)));
    expect(await library()).toEqual([
      expect.objectContaining({ name: "Autumn harvest", dishes: [stored(0, "Squash soup", { [vegan]: "Lentil soup" }), stored(1, "Rye bread"), stored(4, "Potato soup")] }),
    ]);
  });

  it("AC3 (issue 321): the action reads a swap only for the meals after the first: a swap posted for the first meal, or for an option that is not a meal, stores nothing", async () => {
    await signInAs("admin");
    const data = GOOD();
    const size = product.optionTypes.find((type) => type.name === SIZES.name)?.options[0]?.id ?? "no size";
    data.set(swapField(kindId(0), standard), "Beef stew");
    data.set(swapField(kindId(1), standard), "Corn bread");
    data.set(swapField(kindId(1), size), "Big rolls");
    await redirectOf(createMenu(product.id, BEFORE, data));
    expect(await library()).toEqual([expect.objectContaining({ dishes: GOOD_DISHES() })]);
  });
});

// Issue 321, AC3: a form with a fault writes nothing and comes back with everything as posted. What is a fault is
// checkMenu's (src/menus.test.ts); here, that each kind of fault it reports stops the save, and the state handed back.
describe("AC3 (issue 321) — a failed save", () => {
  it("AC3 (issue 321): every field comes back exactly as posted, untrimmed, a field not posted at all as \"\", with the faults; nothing is written", async () => {
    await signInAs("admin");
    const data = new FormData();
    data.set(MENU_NAME_FIELD, "  Autumn harvest  ");
    data.set(dishField(kindId(0)), "  Squash soup ");
    data.set(swapField(kindId(1), vegan), " Corn bread");
    const state = await createMenu(product.id, BEFORE, data);
    expect(state).toEqual(
      typed("  Autumn harvest  ", { 0: { dish: "  Squash soup " }, 1: { vegan: " Corn bread" } }, { dishes: {}, swaps: { [kindId(1)]: { [vegan]: "noDish" } } }),
    );
    expect(await library()).toEqual([]);
  });

  it.each([
    ["no dish at all", (): Blocks => ({ 1: { vegan: "" } }), (): MenuErrors => ({ menu: "noDishes", dishes: {}, swaps: {} })],
    ["a dish over 100 characters", (): Blocks => ({ 0: { dish: "a".repeat(101) } }), (): MenuErrors => ({ dishes: { [kindId(0)]: "tooLong" }, swaps: {} })],
    ["a swap over 100 characters", (): Blocks => ({ 0: { dish: "Squash soup", vegan: "a".repeat(101) } }), (): MenuErrors => ({ dishes: {}, swaps: { [kindId(0)]: { [vegan]: "tooLong" } } })],
    ["a swap on a kind whose dish is blank", (): Blocks => ({ 0: { dish: "Squash soup" }, 2: { vegan: "Kale salad" } }), (): MenuErrors => ({ dishes: {}, swaps: { [kindId(2)]: { [vegan]: "noDish" } } })],
  ])("AC3 (issue 321): %s hands back that fault with everything as typed, and writes nothing", async (_what, blocks, errors) => {
    await signInAs("admin");
    const state = await createMenu(product.id, BEFORE, form("Autumn harvest", blocks()));
    expect(state).toEqual(typed("Autumn harvest", blocks(), errors()));
    expect(await library()).toEqual([]);
  });
});

describe("AC5 — saveMenu", () => {
  it("AC5: it replaces the menu's name and its dishes and swaps whole, keeps it on its weeks, and the admin is back on the list with it saved", async () => {
    await signInAs("admin");
    const menu = await autumn();
    await services.repo.assignWeekMenu(product.id, FEB_14, menu.id);
    const url = await redirectOf(saveMenu(product.id, menu.id, BEFORE, form("Late autumn", { 0: { dish: "Squash soup" }, 1: { dish: "Pumpkin bread", vegan: "Bean bread" } })));
    expect(landing(url)).toEqual({ path: adminProductPath(product.id, "menus"), query: { saved: menu.id } });
    expect(await library()).toEqual([
      expect.objectContaining({ id: menu.id, name: "Late autumn", dishes: [stored(0, "Squash soup"), stored(1, "Pumpkin bread", { [vegan]: "Bean bread" })] }),
    ]);
    expect(await services.repo.listWeekMenus(product.id, product.firstPickupDate)).toEqual(new Map([[FEB_14, menu.id]]));
  });

  it("AC5: a failed check hands back the errors with what was typed, and the menu stays as it was", async () => {
    await signInAs("admin");
    const menu = await autumn();
    const blocks = { 0: { dish: "Pumpkin soup", vegan: "Bean soup" } };
    const state = await saveMenu(product.id, menu.id, BEFORE, form("", blocks));
    expect(state).toEqual(typed("", blocks, { name: "required", dishes: {}, swaps: {} }));
    expect(await services.repo.findMenu(menu.id)).toEqual(menu);
  });

  it.each([
    ["an unknown id", "00000000-0000-4000-8000-000000000000"],
    ["a string that isn't a UUID", "not-a-uuid"],
  ])("AC5: for %s it goes back to the list with no notice, and writes nothing", async (_what, id) => {
    await signInAs("admin");
    const menu = await autumn();
    const url = await redirectOf(saveMenu(product.id, id, BEFORE, form("Late autumn", { 0: { dish: "Pumpkin soup", vegan: "Bean soup" } })));
    expect(landing(url)).toEqual({ path: adminProductPath(product.id, "menus"), query: {} });
    expect(await library()).toEqual([menu]);
  });
});

describe("AC7 — saving a duplicate", () => {
  it("AC7: a save from New menu filled from another menu is a new menu, on no week, and the original keeps its week", async () => {
    await signInAs("admin");
    const original = await autumn();
    await services.repo.assignWeekMenu(product.id, FEB_14, original.id);
    await redirectOf(createMenu(product.id, BEFORE, form("Autumn harvest (copy)", { 0: { dish: "Squash soup", vegan: "Lentil soup" }, 2: { dish: "Roast carrots" } })));
    const copy = (await library()).find((menu) => menu.id !== original.id);
    expect(copy).toMatchObject({ name: "Autumn harvest (copy)" });
    expect(await services.repo.listWeekMenus(product.id, product.firstPickupDate)).toEqual(new Map([[FEB_14, original.id]]));
  });
});

describe("AC14 — each save is the admin's", () => {
  it("AC14: createMenu writes as the admin, so the audit rows name the admin's member id as who acted", async () => {
    const adminId = await signInAs("admin");
    const withActor = vi.spyOn(services.repo, "withActor");
    await redirectOf(createMenu(product.id, BEFORE, GOOD()));
    expect(withActor).toHaveBeenCalledWith({ member: adminId }, expect.any(Function));
  });

  it("AC14: saveMenu writes as the admin", async () => {
    const adminId = await signInAs("admin");
    const menu = await autumn();
    const withActor = vi.spyOn(services.repo, "withActor");
    await redirectOf(saveMenu(product.id, menu.id, BEFORE, GOOD()));
    expect(withActor).toHaveBeenCalledWith({ member: adminId }, expect.any(Function));
  });
});

describe("AC13 — only an admin saves a menu", () => {
  it.each([
    ["a signed-in member whose role is not admin", "member" as const, "/"],
    ["a signed-out visitor", null, "/sign-in"],
  ])("AC13: %s posting either action lands where the other admin screens send them, and nothing is written", async (_who, role, where) => {
    if (role) await signInAs(role);
    const menu = await autumn();
    await expect(redirectOf(createMenu(product.id, BEFORE, GOOD()))).resolves.toBe(where);
    await expect(redirectOf(saveMenu(product.id, menu.id, BEFORE, form("Late autumn", { 0: { dish: "Pumpkin soup", vegan: "Bean soup" } })))).resolves.toBe(where);
    expect(await library()).toEqual([menu]);
  });
});

// Issue 291: each action is bound to the product of the page it is on and asks requireAdminProduct for it, as the page
// does: one accepted and one refused case each. The menu library is not per product; the meals its swaps are read for,
// and where the admin lands, are the bound product's.
describe("issue 291 — the menu actions under their product", () => {
  /** True when the action was Next's not-found. */
  const notFoundOf = async (pending: Promise<unknown>): Promise<boolean> => {
    try {
      await pending;
    } catch (e) {
      if ((e as { notFound?: unknown } | null)?.notFound === true) return true;
      throw e;
    }
    return false;
  };

  /** Another weekly product with a menu type of its own, and a form with a name and the first kind's dish. */
  const lunchClub = () => {
    const lunch = addSupperClub(services.repo, { name: "Lunch Club", optionTypes: [SIZES, { ...MENUS, menuTexts: true }] });
    return { lunch, data: form("Lunch box", { 0: { dish: "Sandwich" } }) };
  };
  /** A weekly product with no menu type: it has no Menus. */
  const noMenus = () => addSupperClub(services.repo, { name: "Crate" });

  it("AC5: createMenu bound to another product with Menus lands on that product's Menus with the menu saved", async () => {
    await signInAs("admin");
    const { lunch, data } = lunchClub();
    const url = await redirectOf(createMenu(lunch.id, BEFORE, data));
    const menus = await library();
    expect(landing(url)).toEqual({ path: adminProductPath(lunch.id, "menus"), query: { saved: menus[0]?.id } });
  });

  it("AC7: createMenu bound to a product with no Menus answers 404 and writes nothing", async () => {
    await signInAs("admin");
    const crate = noMenus();
    await expect(notFoundOf(createMenu(crate.id, BEFORE, GOOD()))).resolves.toBe(true);
    expect(await library()).toEqual([]);
  });

  it("AC5: saveMenu bound to another product with Menus lands on that product's Menus with the menu saved", async () => {
    await signInAs("admin");
    const { lunch, data } = lunchClub();
    const menu = await autumn();
    const url = await redirectOf(saveMenu(lunch.id, menu.id, BEFORE, data));
    expect(landing(url)).toEqual({ path: adminProductPath(lunch.id, "menus"), query: { saved: menu.id } });
  });

  it("AC7: saveMenu bound to a product with no Menus answers 404 and the menu stays as it was", async () => {
    await signInAs("admin");
    const crate = noMenus();
    const menu = await autumn();
    await expect(notFoundOf(saveMenu(crate.id, menu.id, BEFORE, form("Late autumn", { 0: { dish: "Pumpkin soup", vegan: "Bean soup" } })))).resolves.toBe(true);
    expect(await library()).toEqual([menu]);
  });
});
