// Issue 140, AC1 and AC3: the library's list, `MenusList` rendered through react-dom/server with the menus it is
// given and a stand-in for the words the page translates, as app/admin/members-list.test.ts renders MembersList.
// What the page gives it (which menus, in which order, their "Assigned to" lines and the catalog's words) is
// ./page.test.ts's; what the search matches is filterMenus' and a row's line menuLine's (src/menus.test.ts). Issue 321: a
// menu is its dishes in kind order, each with its Vegan swap where it has one; the row's line reads the dishes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Menu } from "@core/menus.js";
import { attributesOf, textsOf } from "../../../../screen-test-helpers";
import { MenusList, type MenusListText } from "./menus-list";
import { adminMenuNewPath, adminMenuPath } from "@core/admin-paths.js";

const TEXT: MenusListText = { search: "Find a menu", searchPlaceholder: "Type to find", noMatch: 'None for "{q}"', duplicate: "Copy it" };

const VEGAN = "option-vegan";
const KINDS = ["Protein Main", "Grain or Bread", "Vegetable Side"];

/** A menu of `dishes` in kind order, each a dish and, when given, its Vegan swap. */
const menu = (id: string, name: string, dishes: [string, string?][]): Menu => ({
  id,
  name,
  dishes: dishes.map(([dish, swap], at) => ({ kindId: `kind-${at}`, kind: KINDS[at] ?? `kind ${at}`, name: dish, swaps: (swap === undefined ? {} : { [VEGAN]: swap }) as Record<string, string> })),
  updatedAt: new Date("2027-02-01T12:00:00.000Z"),
});

const AUTUMN = menu("11111111-1111-4111-8111-111111111111", "Autumn harvest", [["Squash soup", "Lentil soup"], ["Rye bread"], ["Apple cake"]]);
const WINTER = menu("22222222-2222-4222-8222-222222222222", "Winter roots", [["Beef stew", "Mushroom stew"], ["Potato rolls"]]);

const ASSIGNED = { [AUTUMN.id]: "On two weeks", [WINTER.id]: "On no week" };

/** Issue 291: the product whose Menus the list is on; its Edit and Duplicate links are under it. */
const PRODUCT_ID = "5c000000-0000-4000-8000-000000000291";

const render = (menus: Menu[], query?: string) =>
  renderToStaticMarkup(createElement(MenusList, { menus, assigned: ASSIGNED, text: TEXT, productId: PRODUCT_ID, ...(query === undefined ? {} : { query }) }));

/** Each link: where it goes, as a path and query, and its text. */
const linksOf = (html: string): { path: string; query: Record<string, string>; text: string }[] =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => {
    const url = new URL(attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "", "http://haul.test/admin/menus");
    return { path: url.pathname, query: Object.fromEntries(url.searchParams), text: textsOf(inner).join(" ") };
  });

const searchBox = (html: string) => attributesOf(html, "input").filter((input) => input.type === "search");

describe("AC1 — the rows", () => {
  it("AC1, AC8 (issue 321): each menu, in the order given: its name, its dishes on one line, its Assigned line and Duplicate", () => {
    const texts = textsOf(render([WINTER, AUTUMN]));
    const wanted = [
      "Winter roots",
      "Beef stew · Potato rolls",
      "On no week",
      TEXT.duplicate,
      "Autumn harvest",
      "Squash soup · Rye bread · Apple cake",
      "On two weeks",
      TEXT.duplicate,
    ];
    expect(texts.filter((text) => wanted.includes(text))).toEqual(wanted);
  });

  it("AC8 (issue 321): the line is the dishes, not the swaps", () => {
    const texts = textsOf(render([AUTUMN, WINTER]));
    expect(texts).toContain("Squash soup · Rye bread · Apple cake");
    expect(texts.filter((text) => text.includes("Lentil soup") || text.includes("Mushroom stew"))).toEqual([]);
  });

  it("AC1, AC7 (PR 345 review): the menu's name opens its editor, the only link there, and Duplicate opens New menu from it", () => {
    const links = linksOf(render([AUTUMN]));
    expect(links.filter((link) => link.path === adminMenuPath(PRODUCT_ID, AUTUMN.id))).toEqual([{ path: adminMenuPath(PRODUCT_ID, AUTUMN.id), query: {}, text: AUTUMN.name }]);
    expect(links).toContainEqual({ path: adminMenuNewPath(PRODUCT_ID), query: { from: AUTUMN.id }, text: TEXT.duplicate });
  });
});

describe("AC3 — the search", () => {
  it("AC3: with no query the box opens empty, holding the placeholder, and every menu is listed", () => {
    const html = render([AUTUMN, WINTER]);
    const [box, ...others] = searchBox(html);
    expect(others).toEqual([]);
    expect(box?.value ?? "").toBe("");
    expect(box?.placeholder).toBe(TEXT.searchPlaceholder);
    expect(textsOf(html)).toEqual(expect.arrayContaining([TEXT.search, "Autumn harvest", "Winter roots"]));
  });

  it("AC3: a query lists only the menus it matches, the box holding it", () => {
    const html = render([AUTUMN, WINTER], "mushroom");
    expect(searchBox(html)[0]?.value).toBe("mushroom");
    expect(textsOf(html)).toContain("Winter roots");
    expect(textsOf(html)).not.toContain("Autumn harvest");
    expect(textsOf(html)).not.toContain('None for "mushroom"');
  });

  it("AC3: a query that matches nothing says so, with the query, and lists no menu", () => {
    const texts = textsOf(render([AUTUMN, WINTER], "risotto"));
    expect(texts).toContain('None for "risotto"');
    expect(texts).not.toContain("Autumn harvest");
    expect(texts).not.toContain("Winter roots");
  });
});
