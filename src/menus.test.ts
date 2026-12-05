// Issue 140: the menu library's rules, each tested here once, at the layer that owns it: the save check (`checkMenu`),
// the editor's fields (`menuOptions`), which weeks a menu is on (`assignedWeeks`), the search (`filterMenus`) and a row's
// one line (`menuLine`). The actions, pages and adapters that use them check one accepted and one refused case through
// them. Issue 321: a menu is one dish per kind with a swap per later meal. Owned here: which meal owns the dish
// (`mealRoles`), what a meal gets for a kind (`mealDish`), the page's and the email's columns (`menuColumns`) and one
// member's dishes (`memberDishes`). Kind order is the repository's (src/adapters/menu-contract.ts): `Menu.dishes`
// arrives in it, so the fixtures here are written in it.
import { describe, expect, it } from "vitest";
import { createTranslator } from "./i18n.js";
import { SEPARATOR } from "./member-list.js";
import {
  assignedWeeks,
  checkMenu,
  filterMenus,
  mealDish,
  mealRoles,
  mealTitle,
  memberDishes,
  menuColumns,
  menuLine,
  menuOptions,
  type DishKind,
  type Menu,
  type MenuDish,
  type MenuInput,
} from "./menus.js";
import { upcomingWeeks, type ChangedWeek } from "./pickup-week.js";
import type { ProductOption, ProductWithOptions } from "./products.js";

const STANDARD: ProductOption = { id: "option-standard", name: "Standard", priceCents: 0, position: 1 };
const VEGAN: ProductOption = { id: "option-vegan", name: "Vegan", priceCents: 0, position: 2 };
const SPICY: ProductOption = { id: "option-spicy", name: "Spicy", priceCents: 0, position: 3 };

const product = (over: Partial<ProductWithOptions> = {}): ProductWithOptions => ({
  id: "product-1",
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [
    {
      id: "type-size",
      name: "How many people",
      position: 1,
      menuTexts: false,
      options: [
        { id: "option-four", name: "Portioned for 4", priceCents: 7400, position: 1 },
        { id: "option-two", name: "Portioned for 2", priceCents: 4200, position: 2 },
      ],
    },
    { id: "type-menu", name: "Which menu", position: 2, menuTexts: true, options: [STANDARD, VEGAN] },
  ],
  ...over,
});

/** The product with the menu type's options given, in the order given. */
const withMeals = (meals: ProductOption[]): ProductWithOptions => {
  const changed = product();
  const menuType = changed.optionTypes[1];
  if (menuType) menuType.options = meals;
  return changed;
};

const PROTEIN: DishKind = { id: "kind-protein", name: "Protein Main", position: 1 };
const GRAIN: DishKind = { id: "kind-grain", name: "Grain or Bread", position: 2 };
const SALAD: DishKind = { id: "kind-salad", name: "Salad", position: 4 };
const KINDS = [PROTEIN, GRAIN, SALAD];

const dish = (kind: DishKind, name: string, swaps: Record<string, string> = {}): MenuDish => ({ kindId: kind.id, kind: kind.name, name, swaps });

const menuOf = (id: string, name: string, dishes: MenuDish[]): Menu => ({ id, name, dishes, updatedAt: new Date("2027-02-01T12:00:00.000Z") });

/** Squash soup, swapped for Lentil soup for Vegan; Rye bread for both. */
const AUTUMN = menuOf("autumn", "Autumn harvest", [dish(PROTEIN, "Squash soup", { [VEGAN.id]: "Lentil soup" }), dish(GRAIN, "Rye bread")]);

// Issue 321, AC3: the save check. The action posts one entry per kind, each with a swap field per later meal, "" when
// left blank; `input` builds that. Lengths are counted after trimming, with `.length`.
describe("AC3 (issue 321) — checkMenu", () => {
  const MEALS = [STANDARD, VEGAN];
  /** One entry per kind in KINDS: its dish and its Vegan swap by kind id, "" for what is not given. */
  const input = (name: string, given: Record<string, [string, string?]>): MenuInput => ({
    name,
    dishes: KINDS.map((kind) => ({ kindId: kind.id, name: given[kind.id]?.[0] ?? "", swaps: { [VEGAN.id]: given[kind.id]?.[1] ?? "" } })),
  });
  const GOOD = { [PROTEIN.id]: ["Squash soup", "Lentil soup"], [GRAIN.id]: ["Rye bread"] } as Record<string, [string, string?]>;
  const NONE = { dishes: {}, swaps: {} };

  it("AC3 (issue 321): a name and a dish with no fault is no error: { dishes: {}, swaps: {} }", () => {
    expect(checkMenu(input("Autumn harvest", GOOD), KINDS, MEALS)).toEqual(NONE);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
  ])("AC3 (issue 321): a name left %s is required", (_what, name) => {
    expect(checkMenu(input(name, GOOD), KINDS, MEALS)).toEqual({ name: "required", ...NONE });
  });

  it("AC3 (issue 321): a name of 100 characters passes, with trailing spaces too; 101 is too long", () => {
    expect(checkMenu(input(`${"a".repeat(100)}   `, GOOD), KINDS, MEALS)).toEqual(NONE);
    expect(checkMenu(input("a".repeat(101), GOOD), KINDS, MEALS)).toEqual({ name: "tooLong", ...NONE });
  });

  it("AC3 (issue 321): a dish of 100 characters passes, with spaces around it too; 101 is too long, under its kind's id", () => {
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [GRAIN.id]: [`  ${"a".repeat(100)}  `] }), KINDS, MEALS)).toEqual(NONE);
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [GRAIN.id]: ["a".repeat(101)] }), KINDS, MEALS)).toEqual({ dishes: { [GRAIN.id]: "tooLong" }, swaps: {} });
  });

  it("AC3 (issue 321): a swap of 100 characters passes, with spaces around it too; 101 is too long, under its kind's id and its meal's id", () => {
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [PROTEIN.id]: ["Squash soup", `  ${"a".repeat(100)}  `] }), KINDS, MEALS)).toEqual(NONE);
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [PROTEIN.id]: ["Squash soup", "a".repeat(101)] }), KINDS, MEALS)).toEqual({
      dishes: {},
      swaps: { [PROTEIN.id]: { [VEGAN.id]: "tooLong" } },
    });
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
  ])("AC3 (issue 321): a swap on a kind whose dish is %s is noDish", (_what, blank) => {
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [SALAD.id]: [blank, "Beet salad"] }), KINDS, MEALS)).toEqual({
      dishes: {},
      swaps: { [SALAD.id]: { [VEGAN.id]: "noDish" } },
    });
  });

  it("AC3 (issue 321): a swap of only spaces is blank: on a kind whose dish is blank it raises no noDish", () => {
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [SALAD.id]: ["", "   "] }), KINDS, MEALS)).toEqual(NONE);
  });

  it("AC3 (issue 321): a swap over the limit on a kind whose dish is blank is noDish, not tooLong", () => {
    expect(checkMenu(input("Autumn harvest", { ...GOOD, [SALAD.id]: ["", "a".repeat(101)] }), KINDS, MEALS)).toEqual({
      dishes: {},
      swaps: { [SALAD.id]: { [VEGAN.id]: "noDish" } },
    });
  });

  it.each([
    ["every dish empty", {}],
    ["every dish only spaces", { [PROTEIN.id]: ["  "], [GRAIN.id]: [" "], [SALAD.id]: ["   "] }],
  ] as [string, Record<string, [string, string?]>][])("AC3 (issue 321): a menu with %s has no dish at all: menu is noDishes", (_what, given) => {
    expect(checkMenu(input("Autumn harvest", given), KINDS, MEALS)).toEqual({ menu: "noDishes", ...NONE });
  });

  it("AC3 (issue 321): every field at fault is reported at once", () => {
    const given = { [PROTEIN.id]: ["a".repeat(101)], [GRAIN.id]: ["Rye bread", "a".repeat(101)], [SALAD.id]: ["", "Beet salad"] } as Record<string, [string, string?]>;
    expect(checkMenu(input("a".repeat(101), given), KINDS, MEALS)).toEqual({
      name: "tooLong",
      dishes: { [PROTEIN.id]: "tooLong" },
      swaps: { [GRAIN.id]: { [VEGAN.id]: "tooLong" }, [SALAD.id]: { [VEGAN.id]: "noDish" } },
    });
  });

  it("AC3 (issue 321): with no dish and a blank name, both are reported, and a swap on a blank dish with them", () => {
    expect(checkMenu(input("", { [GRAIN.id]: ["", "Corn bread"] }), KINDS, MEALS)).toEqual({
      name: "required",
      menu: "noDishes",
      dishes: {},
      swaps: { [GRAIN.id]: { [VEGAN.id]: "noDish" } },
    });
  });
});

// Issue 321: which meal owns the dish. The first meal by position is the dish's; the meals after it take swaps.
describe("AC1 (issue 321) — mealRoles", () => {
  it("AC1 (issue 321): the first meal by position owns the dish and the rest, in position order, take swaps, whatever order they are stored in", () => {
    expect(mealRoles(withMeals([SPICY, VEGAN, STANDARD]))).toEqual({ first: STANDARD, later: [VEGAN, SPICY] });
  });

  it("AC1 (issue 321): with no type marked there is no first meal and none later; guards the case above", () => {
    const unmarked = product();
    for (const type of unmarked.optionTypes) type.menuTexts = false;
    expect(mealRoles(unmarked)).toEqual({ first: null, later: [] });
  });
});

// Issue 321, AC5: what a meal gets for a kind, the one rule the page, the email, Upcoming weeks and the menus list go
// through. Each of them checks one swapped and one unswapped case through it.
describe("AC5 (issue 321) — mealDish", () => {
  it("AC5 (issue 321): a later meal with a swap for the kind gets its swap", () => {
    expect(mealDish(dish(PROTEIN, "Squash soup", { [VEGAN.id]: "Lentil soup" }), VEGAN, false)).toBe("Lentil soup");
  });

  it("AC5 (issue 321): a later meal with no swap for the kind gets the dish", () => {
    expect(mealDish(dish(GRAIN, "Rye bread", { [SPICY.id]: "Chili bread" }), VEGAN, false)).toBe("Rye bread");
  });

  it("AC5 (issue 321): the first meal always gets the dish, even with a swap held under its own id", () => {
    expect(mealDish(dish(PROTEIN, "Squash soup", { [STANDARD.id]: "Beef stew", [VEGAN.id]: "Lentil soup" }), STANDARD, true)).toBe("Squash soup");
  });

  it("AC9 (issue 321): with a third meal, each later meal gets its own swap", () => {
    const both = dish(PROTEIN, "Squash soup", { [VEGAN.id]: "Lentil soup", [SPICY.id]: "Chili soup" });
    expect([mealDish(both, VEGAN, false), mealDish(both, SPICY, false)]).toEqual(["Lentil soup", "Chili soup"]);
  });
});

// Issue 321, AC5 and AC6: the menu as the page's table and the email's blocks read it. Retargeted from issue 141's
// menuSections.
describe("AC5, AC6 (issue 321) — menuColumns", () => {
  it("AC5 (issue 321): one column per menu option, in position order, each its meal and what mealDish gives it for every dish, in the menu's order", () => {
    expect(menuColumns(withMeals([VEGAN, STANDARD]), AUTUMN)).toEqual([
      {
        meal: STANDARD,
        dishes: [
          { kind: "Protein Main", name: "Squash soup" },
          { kind: "Grain or Bread", name: "Rye bread" },
        ],
      },
      {
        meal: VEGAN,
        dishes: [
          { kind: "Protein Main", name: "Lentil soup" },
          { kind: "Grain or Bread", name: "Rye bread" },
        ],
      },
    ]);
  });

  it("AC9 (issue 321): a third option on the marked type is a third column, with no code change", () => {
    const spicy = menuOf("autumn", "Autumn harvest", [dish(PROTEIN, "Squash soup", { [VEGAN.id]: "Lentil soup", [SPICY.id]: "Chili soup" })]);
    expect(menuColumns(withMeals([STANDARD, VEGAN, SPICY]), spicy).map((column) => [column.meal.name, column.dishes.map((d) => d.name)])).toEqual([
      ["Standard", ["Squash soup"]],
      ["Vegan", ["Lentil soup"]],
      ["Spicy", ["Chili soup"]],
    ]);
  });

  it("AC5 (issue 321): with no type marked there are no columns; guards the cases above", () => {
    const unmarked = product();
    for (const type of unmarked.optionTypes) type.menuTexts = false;
    expect(menuColumns(unmarked, AUTUMN)).toEqual([]);
  });
});

describe("AC4 — menuOptions", () => {
  it("AC4: the options of the type marked menuTexts, in position order", () => {
    const reversed = product();
    const menuType = reversed.optionTypes[1];
    if (menuType) menuType.options = [VEGAN, STANDARD];
    expect(menuOptions(reversed)).toEqual([STANDARD, VEGAN]);
  });

  it("AC4: a third option on the marked type is a third field, with no code change", () => {
    const spicy: ProductOption = { id: "option-spicy", name: "Spicy", priceCents: 0, position: 3 };
    const three = product();
    const menuType = three.optionTypes[1];
    if (menuType) menuType.options = [STANDARD, VEGAN, spicy];
    expect(menuOptions(three).map((option) => option.name)).toEqual(["Standard", "Vegan", "Spicy"]);
  });

  it("AC4: with no type marked there are none", () => {
    const unmarked = product();
    for (const type of unmarked.optionTypes) type.menuTexts = false;
    expect(menuOptions(unmarked)).toEqual([]);
  });

  it("AC4: a type with no menuTexts at all reads as unmarked", () => {
    const absent = product();
    for (const type of absent.optionTypes) delete type.menuTexts;
    expect(menuOptions(absent)).toEqual([]);
  });
});

describe("AC1 — assignedWeeks", () => {
  // Wednesday, February 3, 2027, noon in Cleveland: the calendar lists February 7 to April 25.
  const NOW = new Date("2027-02-03T17:00:00.000Z");
  const closed = (weekOf: string): ChangedWeek => ({ weekOf, closedAt: new Date("2027-02-02T15:00:00.000Z"), note: null, firstDay: null, lastDay: null });

  it("AC1: the weeks given that hold the menu, in the order given", () => {
    const weeks = upcomingWeeks(product(), NOW, []);
    const menus = new Map([
      ["2027-02-21", "autumn"],
      ["2027-02-07", "autumn"],
      ["2027-02-14", "winter"],
    ]);
    expect(assignedWeeks("autumn", weeks, menus).map((week) => week.weekOf)).toEqual(["2027-02-07", "2027-02-21"]);
  });

  it("AC1: a closed week is left out, and comes back once it is open", () => {
    const menus = new Map([
      ["2027-02-07", "autumn"],
      ["2027-02-14", "autumn"],
    ]);
    expect(assignedWeeks("autumn", upcomingWeeks(product(), NOW, [closed("2027-02-14")]), menus).map((week) => week.weekOf)).toEqual(["2027-02-07"]);
    expect(assignedWeeks("autumn", upcomingWeeks(product(), NOW, []), menus).map((week) => week.weekOf)).toEqual(["2027-02-07", "2027-02-14"]);
  });

  it("AC1: a menu whose only week is closed is on none", () => {
    const weeks = upcomingWeeks(product(), NOW, [closed("2027-02-14")]);
    expect(assignedWeeks("autumn", weeks, new Map([["2027-02-14", "autumn"]]))).toEqual([]);
  });

  it("AC1: a week the calendar no longer lists, its pickup passed, is not among them", () => {
    const weeks = upcomingWeeks(product(), NOW, []);
    expect(assignedWeeks("autumn", weeks, new Map([["2027-01-31", "autumn"]]))).toEqual([]);
  });
});

describe("AC3 (issue 140), AC8 (issue 321) — filterMenus", () => {
  const WINTER = menuOf("winter", "Winter Roots", [dish(PROTEIN, "Beef stew", { [VEGAN.id]: "Mushroom stew" }), dish(GRAIN, "Potato rolls")]);
  const SPRING = menuOf("spring", "Spring Greens", [dish(PROTEIN, "Pea soup", { [VEGAN.id]: "Nettle soup" })]);
  const ALL = [AUTUMN, WINTER, SPRING];

  it("AC3: a name matches, ignoring case", () => {
    expect(filterMenus(ALL, "wInTeR")).toEqual([WINTER]);
  });

  it("AC8 (issue 321): any of a menu's dishes or swaps matches, ignoring case", () => {
    expect(filterMenus(ALL, "lentil")).toEqual([AUTUMN]);
    expect(filterMenus(ALL, "POTATO")).toEqual([WINTER]);
    expect(filterMenus(ALL, "SOUP")).toEqual([AUTUMN, SPRING]);
  });

  it("AC3: the query is trimmed, and the menus keep the order given", () => {
    expect(filterMenus([SPRING, WINTER, AUTUMN], "  stew ")).toEqual([WINTER]);
    expect(filterMenus([SPRING, AUTUMN], " soup ")).toEqual([SPRING, AUTUMN]);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
  ])("AC3: a query left %s lists every menu", (_what, query) => {
    expect(filterMenus(ALL, query)).toEqual(ALL);
  });

  it("AC3: a query that matches nothing lists none", () => {
    expect(filterMenus(ALL, "risotto")).toEqual([]);
  });
});

describe("AC1 (issue 140), AC8 (issue 321) — menuLine", () => {
  it("AC8 (issue 321): the dishes, in the menu's order, joined with SEPARATOR, and no swap", () => {
    expect(menuLine(AUTUMN)).toBe(["Squash soup", "Rye bread"].join(SEPARATOR));
  });

  it("AC1: one dish is itself", () => {
    expect(menuLine(menuOf("spring", "Spring Greens", [dish(SALAD, "Pea shoots", { [VEGAN.id]: "Pea tendrils" })]))).toBe("Pea shoots");
  });
});

// Issue 243: one member's dishes on a menu, the one home the week list's rolldown reads. Issue 321: they are the column
// of the member's meal, what mealDish (above) gives it for each dish; the page takes one case through it.
describe("AC7 (issue 321) — memberDishes", () => {
  const picks = (menu: string, size = "Portioned for 2") => [
    { typeName: "How many people", optionName: size },
    { typeName: "Which menu", optionName: menu },
  ];

  it("AC7 (issue 321): the dishes of the member's own meal, in the menu's order: the first meal's are the dishes, a later meal's its swaps or else the dishes", () => {
    expect(memberDishes(product(), AUTUMN, picks("Standard"))).toEqual(["Squash soup", "Rye bread"]);
    expect(memberDishes(product(), AUTUMN, picks("Vegan"))).toEqual(["Lentil soup", "Rye bread"]);
  });

  it("AC7 (issue 321): the meal is the pick of the type marked menuTexts: another type's pick of the same name is not it", () => {
    const named = product();
    const sizes = named.optionTypes[0];
    if (sizes) sizes.options = [{ id: "option-size-vegan", name: "Vegan", priceCents: 0, position: 1 }];
    expect(memberDishes(named, AUTUMN, picks("Standard", "Vegan"))).toEqual(["Squash soup", "Rye bread"]);
    expect(memberDishes(named, AUTUMN, [{ typeName: "How many people", optionName: "Vegan" }])).toEqual([]);
  });

  it("AC4 (issue 325): a menu option with a detail is still found by its name: a member whose pick is it gets its dishes", () => {
    const detailed = withMeals([STANDARD, { ...VEGAN, detail: "Plants" }]);
    expect(memberDishes(detailed, AUTUMN, picks("Vegan"))).toEqual(["Lentil soup", "Rye bread"]);
  });

  it("AC7 (issue 321): none when the member has no pick of the marked type, and none when no type is marked; guards the cases above", () => {
    expect(memberDishes(product(), AUTUMN, [])).toEqual([]);
    const unmarked = product();
    for (const type of unmarked.optionTypes) type.menuTexts = false;
    expect(memberDishes(unmarked, AUTUMN, picks("Standard"))).toEqual([]);
  });
});

// Issue 325: a menu option's title, the one home the menu page and the menu email both head a menu with. Its output is
// asserted whole here; the page and the email check only that they use it. With a detail it is the catalog's
// `menu.mealTitle`, which carries the name and the detail as values; with none, the name alone.
describe("AC4 (issue 325) — mealTitle", () => {
  const t = createTranslator("en");

  it("AC4: an option with a detail is titled by menu.mealTitle, filled with its name and its detail", () => {
    const title = mealTitle(t, { name: "Herbivore", detail: "Vegan" });
    expect(title).toBe(t("menu.mealTitle", { name: "Herbivore", detail: "Vegan" }));
    expect(title).toContain("Herbivore");
    expect(title).toContain("Vegan");
  });

  it.each([
    ["null", null],
    ["absent", undefined],
  ])("AC4: an option with its detail %s is titled by its name alone", (_what, detail) => {
    expect(mealTitle(t, detail === undefined ? { name: "Omnivore" } : { name: "Omnivore", detail })).toBe("Omnivore");
  });
});
