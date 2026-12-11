// Issue 141, AC7: the public menu page, `await MenuPage()` with `next/headers` faked and the composition root mocked, as
// app/admin/members/[subscription]/page.test.ts renders its page. Which week is current and what it holds is
// currentWeekMenu's (src/menu-run.test.ts); what a meal gets for a kind is mealDish's and the columns menuColumns'
// (src/menus.test.ts); the join panel's price and size are cheapestChoices' (src/products.test.ts). Here each of the page's
// states goes through it once. Which state shows is read from its heading's catalog line; the week, the menu and the price
// are values. Issue 321: the menu is one MenuTable, read as the props the page gives it: a column per meal headed by its
// mealTitle, and a row per kind with a dish, in kind order, its cells what each meal gets.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { createTranslator, type Language } from "@core/i18n.js";
import { mealTitle, type DishKind, type Menu } from "@core/menus.js";
import { formatUsdWhole } from "@core/money.js";
import { pickupWeek, pickupWhereLine, weekTitle, type PickupWeek } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { MenuTable } from "../../components/ui/menu-table";
import { MENUS, SIZES } from "../admin/subscribers-fixture";
import { emptyRequest } from "../next-headers-fake";
import { attributesOf, escapeRegExp, findAll, textsOf } from "../screen-test-helpers";
import { SiteHeader } from "../site-header";
import MenuPage from "./page";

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
vi.mock("next/navigation", async () => ({
  redirect: (await import("../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the menu page has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));

/** Thursday January 14, noon in Cleveland: the current week is January 17. */
const NOW = new Date("2027-01-14T17:00:00.000Z");
const WEEK = "2027-01-17";
const NEXT = "2027-01-24";

const t = createTranslator("en");
// The cheapest of each type: 2 people at $50 and Standard at $0 (app/admin/subscribers-fixture.ts). The panel picks
// this line over menu.join.bodyNoSize because the product has a size.
const JOIN_BODY = t("menu.join.body", { price: formatUsdWhole(5000), size: "2 people" });
// The heading is the choice between the two states: the week's menu, or the menu on the way.
const ON_THE_WAY = t("menu.onTheWay");

let product: ProductWithOptions;
let autumn: Menu;
let kinds: DishKind[];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  vi.mocked(SiteHeader).mockClear();
  product = services.repo.addProduct({
    name: "Supper Club",
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [SIZES, { ...MENUS, menuTexts: true }],
  });
  const vegan = product.optionTypes[1]?.options[1]?.id ?? "no vegan";
  kinds = await services.repo.listDishKinds();
  // Squash soup, swapped for Lentil soup for Vegan; Rye bread for both; no Vegetable Side; Barley salad for both. Given
  // out of kind order: the repository reads them back in it.
  autumn = await services.repo.createMenu({
    name: "Autumn harvest",
    dishes: [dishAt(3, "Barley salad"), dishAt(0, "Squash soup", { [vegan]: "Lentil soup" }), dishAt(1, "Rye bread")],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

/** The week holds the autumn menu, and its email has gone out. */
const sent = async (week: string = WEEK): Promise<void> => {
  await services.repo.assignWeekMenu(product.id, week, autumn.id);
  await services.repo.markWeekMenuSent(product.id, week, NOW);
};

const render = async (): Promise<string> => renderToStaticMarkup(await MenuPage());

/** Issue 321: a dish for the kind at `at` in kind order, with its swaps by option id. */
const dishAt = (at: number, name: string, swaps: Record<string, string> = {}) => ({ kindId: kinds[at]?.id ?? `no kind ${at}`, name, swaps });

/** The props of each MenuTable the page draws: the menu as the page reads it. */
const tablesOf = async () => findAll(await MenuPage(), MenuTable).map((table) => table.props as { columns: string[]; rows: { kind: string; cells: string[] }[] });

const titleOf = (week: PickupWeek, language: Language = "en") => weekTitle(createTranslator(language), week, language);
const pickupOf = (week: PickupWeek, language: Language = "en") => pickupWhereLine(createTranslator(language), week, language);

/** Each link on the page: where it goes and its text. */
const linksOf = (html: string): { href: string; text: string }[] =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
    href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
    text: textsOf(inner).join(" "),
  }));

const heading = (week: PickupWeek) => t("menu.heading", { week: titleOf(week) });
/** Whether some text run on the page carries `value`. */
const carries = (html: string, value: string) => textsOf(html).some((text) => text.includes(value));
const joinsSupperClub = (html: string) => linksOf(html).some((link) => link.href === "/supper-club");

describe("AC7 — the menu, once its email has gone out", () => {
  it("AC7, AC5 (issue 321): signed out, it shows Menu for the week, Pick up, one MenuTable of the week's menu, then the join panel", async () => {
    await sent();
    const html = await render();
    expect(await tablesOf()).toEqual([
      {
        columns: ["Standard", "Vegan"],
        rows: [
          { kind: "Protein Main", cells: ["Squash soup", "Lentil soup"] },
          { kind: "Grain or Bread", cells: ["Rye bread", "Rye bread"] },
          { kind: "Salad", cells: ["Barley salad", "Barley salad"] },
        ],
      },
    ]);
    expect(textsOf(html)).toContain(heading(pickupWeek(product, WEEK, null)));
    expect(carries(html, pickupOf(pickupWeek(product, WEEK, null)))).toBe(true);
    expect(textsOf(html)).toContain(JOIN_BODY);
    expect(joinsSupperClub(html)).toBe(true);
  });

  it("AC7: the page is public: the header is the signed-out one with Sign in", async () => {
    await sent();
    await render();
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ account: "sign-in" }));
  });

  it("AC7: Join the Supper Club links to /supper-club", async () => {
    await sent();
    expect(joinsSupperClub(await render())).toBe(true);
  });

  it("AC7: a moved week is named by its moved days, and Pick up names them", async () => {
    const moved: PickupWeek = { weekOf: WEEK, firstDay: "2027-01-16", lastDay: "2027-01-17", moved: true };
    await services.repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: moved.firstDay, lastDay: moved.lastDay });
    await sent();
    const html = await render();
    expect(textsOf(html)).toContain(heading(moved));
    expect(carries(html, pickupOf(moved))).toBe(true);
  });

  it("AC7: a closed week is never the current one: with January 17 closed, January 24's menu shows", async () => {
    await services.repo.assignWeekMenu(product.id, WEEK, autumn.id);
    await services.repo.closePickupWeek(product.id, WEEK, null, new Date("2027-01-12T15:00:00.000Z"));
    await sent(NEXT);
    expect(textsOf(await render())).toContain(heading(pickupWeek(product, NEXT, null)));
  });
});

// Issue 231, AC6: the current week's note, shown with its menu. The note is a value, so it is read as the page's text;
// with none, the page is the same page less the note's element: nothing stands in its place.
describe("AC6 (issue 231) — the week's note on the menu page", () => {
  const NOTE = "Bring a cooler bag this week";
  const noteOn = (week: string) => services.repo.savePickupWeek(product.id, { weekOf: week, closedAt: null, note: NOTE, firstDay: null, lastDay: null });

  /** The one element whose whole text is the note, as markup; undefined when there is none. */
  const noteElementOf = (html: string): string | undefined => new RegExp(`<(\\w+)\\b[^>]*>\\s*${escapeRegExp(NOTE)}\\s*</\\1>`).exec(html)?.[0];

  it("AC6 (issue 231): the current week's note shows with its menu, as the note line", async () => {
    await noteOn(WEEK);
    await sent();
    const html = await render();
    expect(textsOf(html)).toContain(heading(pickupWeek(product, WEEK, null)));
    expect(textsOf(html)).toContain(t("menu.note", { note: NOTE }));
    expect(carries(html, NOTE)).toBe(true);
  });

  it("AC6 (issue 231): with no note, the page renders no note element: it is the noted page with the note's element taken out", async () => {
    await sent();
    const withoutNote = await render();
    await noteOn(WEEK);
    const withNote = await render();
    const element = noteElementOf(withNote);
    expect(element, "the noted page has an element whose whole text is the note").toBeDefined();
    expect(withNote.replace(element ?? "", "")).toBe(withoutNote);
  });

  it("AC6 (issue 231): the note shows only where the menu does: a noted week whose email has not gone out is on the way, with no note", async () => {
    await noteOn(WEEK);
    await services.repo.assignWeekMenu(product.id, WEEK, autumn.id);
    const html = await render();
    expect(textsOf(html)).toContain(ON_THE_WAY);
    expect(carries(html, NOTE)).toBe(false);
  });
});

describe("AC7 — the menu is on the way", () => {
  const onTheWay = (html: string) => ({
    onTheWay: textsOf(html).includes(ON_THE_WAY),
    joins: joinsSupperClub(html),
    menuShown: textsOf(html).some((text) => text === "Squash soup" || text === "Lentil soup"),
  });
  const ON_THE_WAY_STATE = { onTheWay: true, joins: true, menuShown: false };

  it("AC7: a week with a menu whose email has not gone out says the menu is on the way, with the join panel, and shows no menu", async () => {
    await services.repo.assignWeekMenu(product.id, WEEK, autumn.id);
    expect(onTheWay(await render())).toEqual(ON_THE_WAY_STATE);
  });

  it("AC7: a week with no menu says the same", async () => {
    expect(onTheWay(await render())).toEqual(ON_THE_WAY_STATE);
  });

  it("AC7: with no current week at all, every listed week closed, it says the same", async () => {
    for (let i = 0; i < 12; i++) {
      const week = new Date(Date.parse(`${WEEK}T00:00:00Z`) + i * 7 * 86_400_000).toISOString().slice(0, 10);
      await services.repo.closePickupWeek(product.id, week, null, NOW);
    }
    expect(onTheWay(await render())).toEqual(ON_THE_WAY_STATE);
  });

  it("AC7: the next week's menu sent does not stand in for the current week's: January 24 sent and January 17 not is still on the way", async () => {
    await services.repo.assignWeekMenu(product.id, WEEK, autumn.id);
    await sent(NEXT);
    expect(onTheWay(await render())).toEqual(ON_THE_WAY_STATE);
  });
});

// Issue 325, AC4: each meal's heading is its menu option's title, what mealTitle makes (src/menus.test.ts owns its
// form). Issue 321: read as MenuTable's column headings, in order.
describe("AC4 (issue 325) — each meal is headed by its menu option's title", () => {
  const DETAIL = "Meat and fish";

  it("AC4: the first menu option, with a detail, is headed by menu.mealTitle filled with its name and detail; the second, with none, by its name alone, in that order", async () => {
    services.repo = new InMemoryRepository();
    const [standard, vegan] = MENUS.options;
    const detailed = services.repo.addProduct({
      name: "Supper Club",
      cap: 50,
      firstPickupDate: "2027-01-03",
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [SIZES, { ...MENUS, menuTexts: true, options: [{ ...(standard ?? { name: "Standard", priceCents: 0, position: 1 }), detail: DETAIL }, ...(vegan ? [vegan] : [])] }],
    });
    const second = detailed.optionTypes[1]?.options[1]?.id ?? "no second";
    kinds = await services.repo.listDishKinds();
    const menu = await services.repo.createMenu({ name: "Autumn harvest", dishes: [dishAt(0, "Squash soup", { [second]: "Lentil soup" })] });
    await services.repo.assignWeekMenu(detailed.id, WEEK, menu.id);
    await services.repo.markWeekMenuSent(detailed.id, WEEK, NOW);

    const headings = (await tablesOf()).map((table) => table.columns);
    expect(headings).toEqual([[t("menu.mealTitle", { name: "Standard", detail: DETAIL }), "Vegan"]]);
    const [first] = detailed.optionTypes[1]?.options ?? [];
    expect(headings[0]?.[0]).toBe(first ? mealTitle(t, first) : "no first meal");
  });
});

// Issue 321, AC9: a kind and a meal added by SQL alone. A sixth kind, added through the in-memory repository's seam, is a
// row in its position; a third option on the meal type is a third column.
describe("AC9 (issue 321) — a kind and a meal added by SQL", () => {
  it("AC9 (issue 321): a menu with a dish for a sixth kind shows it as the last row, and a third meal is a third column with its own cells", async () => {
    services.repo = new InMemoryRepository();
    const three = services.repo.addProduct({
      name: "Supper Club",
      cap: 50,
      firstPickupDate: "2027-01-03",
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [SIZES, { ...MENUS, menuTexts: true, options: [...MENUS.options, { name: "Spicy", priceCents: 0, position: 3 }] }],
    });
    const [, vegan, spicy] = three.optionTypes[1]?.options ?? [];
    services.repo.addDishKind({ name: "Dessert", position: 6 });
    kinds = await services.repo.listDishKinds();
    const menu = await services.repo.createMenu({
      name: "Autumn harvest",
      dishes: [dishAt(5, "Apple cake"), dishAt(0, "Squash soup", { [vegan?.id ?? "no vegan"]: "Lentil soup", [spicy?.id ?? "no spicy"]: "Chili soup" })],
    });
    await services.repo.assignWeekMenu(three.id, WEEK, menu.id);
    await services.repo.markWeekMenuSent(three.id, WEEK, NOW);

    expect(await tablesOf()).toEqual([
      {
        columns: ["Standard", "Vegan", "Spicy"],
        rows: [
          { kind: "Protein Main", cells: ["Squash soup", "Lentil soup", "Chili soup"] },
          { kind: "Dessert", cells: ["Apple cake", "Apple cake", "Apple cake"] },
        ],
      },
    ]);
  });
});

// Issue 330: the join panel is left out for a signed-in member with an active Supper Club, in both of the page's states,
// and kept for a signed-in member without one. Who counts is findActiveSubscription's (src/adapters/signup-contract.ts);
// here one active member, one never joined and one cancelled go through the page. Whether the panel shows is a choice,
// read by its title's catalog line and its link to /supper-club; the state beside it by its heading's catalog line.
describe("issue 330 — the join panel and a signed-in member", () => {
  const JOIN_TITLE = t("menu.join.title");

  /** Ada, signed in with a session cookie for her. */
  const signIn = async () => {
    const member = await services.repo.createMember({ email: "ada@example.com" });
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
    return member;
  };

  /** A paid, confirmed signup for the member: an active subscription; its id. */
  const subscribe = async (memberId: string): Promise<string> => {
    const rows = await services.repo.savePendingSignup({
      memberId,
      productId: product.id,
      choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
      firstChargeCents: 5000,
      weeklyCents: 5000,
      pickupDate: "2027-01-03",
      consentText: "I agree to a weekly charge of $50.",
      consentAt: new Date("2026-12-01T17:00:00.000Z"),
    });
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    return rows.subscriptionId;
  };

  /** Whether the panel's parts show: its title, its body with the price, its link to /supper-club. */
  const panelOf = (html: string) => ({ title: textsOf(html).includes(JOIN_TITLE), body: textsOf(html).includes(JOIN_BODY), joins: joinsSupperClub(html) });
  const PANEL = { title: true, body: true, joins: true };

  it("AC1: a member with an active Supper Club, the week's menu sent, sees the week's menu and no join panel: no join title and no link to /supper-club", async () => {
    await subscribe((await signIn()).id);
    await sent();
    const html = await render();
    expect({ title: textsOf(html).includes(JOIN_TITLE), joins: joinsSupperClub(html), menu: textsOf(html).includes(heading(pickupWeek(product, WEEK, null))) }).toEqual({
      title: false,
      joins: false,
      menu: true,
    });
  });

  it("AC2: the same member, the week's menu email not gone out, sees the menu on the way and no join panel: no join title and no link to /supper-club", async () => {
    await subscribe((await signIn()).id);
    await services.repo.assignWeekMenu(product.id, WEEK, autumn.id);
    const html = await render();
    expect({ title: textsOf(html).includes(JOIN_TITLE), joins: joinsSupperClub(html), onTheWay: textsOf(html).includes(ON_THE_WAY) }).toEqual({
      title: false,
      joins: false,
      onTheWay: true,
    });
  });

  it("AC3: a signed-in member with no subscription at all, the menu sent, sees the join panel: its title, its body with the price, and the link to /supper-club", async () => {
    await signIn();
    await sent();
    expect(panelOf(await render())).toEqual(PANEL);
  });

  it("AC3: a signed-in member whose only subscription is cancelled, the menu sent, sees the join panel the same way", async () => {
    const member = await signIn();
    expect(await services.repo.cancelSubscription(await subscribe(member.id), NOW), "the subscription was active, and is now cancelled").toBe(true);
    await sent();
    expect(panelOf(await render())).toEqual(PANEL);
  });
});
