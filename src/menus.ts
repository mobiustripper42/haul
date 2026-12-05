// Issue 140: the menu library's rules, one home for the actions, the pages and the client lists.
import type { Translator } from "./i18n.js";
import { SEPARATOR } from "./member-list.js";
import type { AdminWeek } from "./pickup-week.js";
import type { ProductOption, ProductOptionType, ProductWithOptions } from "./products.js";

/** A kind of dish, a row of `dish_kinds`: configuration the operator edits by SQL (DEC-007), shared by every product. */
export type DishKind = { id: string; name: string; position: number };

/** A menu's dish for a kind, with its kind's name: the first meal's dish, and the swaps of the later meals, keyed by option id. */
export type MenuDish = { kindId: string; kind: string; name: string; swaps: Record<string, string> };

/** A menu: its name and its dishes, already in kind position order. */
export type Menu = { id: string; name: string; dishes: MenuDish[]; updatedAt: Date };

export type MenuInput = { name: string; dishes: { kindId: string; name: string; swaps: Record<string, string> }[] };

/** The faults of a menu as posted: `dishes` keyed by kind id, `swaps` by kind id and then option id. */
export type MenuErrors = {
  name?: "required" | "tooLong";
  menu?: "noDishes";
  dishes: Record<string, "tooLong">;
  swaps: Record<string, Record<string, "tooLong" | "noDish">>;
};

/** The longest name and the longest dish or swap, in characters. */
export const MENU_LIMITS = { name: 100, dish: 100 };

/** The five kinds' names in position order: read by the `supper-club` seed and by the in-memory repository's starting kinds. */
export const SEED_DISH_KINDS: readonly string[] = ["Protein Main", "Grain or Bread", "Vegetable Side", "Salad", "Soup or Stew"];

/** The product's option type marked `menuTexts`, the one whose options are the meals a menu is read for (issue 243). */
function menuTextsType(product: ProductWithOptions): ProductOptionType | undefined {
  return product.optionTypes.find((candidate) => candidate.menuTexts === true);
}

/**
 * The meals of the product's option type marked `menuTexts`, in position order; `[]` when none is marked.
 *
 * The first meal by `position` owns each dish and every later meal takes a swap (issue 321). Changing the meals'
 * positions by SQL would quietly hand every dish to the other meal and every swap to this one: swap them back, and
 * remember an email sent in between is not repaired.
 */
export function menuOptions(product: ProductWithOptions): ProductOption[] {
  const type = menuTextsType(product);
  return type ? [...type.options].sort((a, b) => a.position - b.position) : [];
}

/** The meal that owns the dish and the meals that take swaps, from meals in position order: the one home of the split. */
function splitMeals(meals: ProductOption[]): { first: ProductOption | null; later: ProductOption[] } {
  return { first: meals[0] ?? null, later: meals.slice(1) };
}

/** Which meal owns the dish (the first by position) and which take swaps (the rest, in position order); built on `menuOptions`. */
export function mealRoles(product: ProductWithOptions): { first: ProductOption | null; later: ProductOption[] } {
  return splitMeals(menuOptions(product));
}

/**
 * Checks the menu as it would be saved: the name and every dish and swap trimmed, counted with `.length`. `input` holds
 * one entry per kind; `meals` are the product's meals in position order, the first owning the dish, so only the rest are
 * read for swaps. A blank swap is no fault; a swap on a blank dish is `noDish`, even when it is also too long.
 */
export function checkMenu(input: MenuInput, kinds: DishKind[], meals: ProductOption[]): MenuErrors {
  const errors: MenuErrors = { dishes: {}, swaps: {} };
  const name = input.name.trim();
  if (name === "") errors.name = "required";
  else if (name.length > MENU_LIMITS.name) errors.name = "tooLong";
  const { later } = splitMeals(meals);
  let anyDish = false;
  for (const kind of kinds) {
    const entry = input.dishes.find((candidate) => candidate.kindId === kind.id);
    const dish = (entry?.name ?? "").trim();
    if (dish !== "") anyDish = true;
    if (dish.length > MENU_LIMITS.dish) errors.dishes[kind.id] = "tooLong";
    for (const meal of later) {
      const swap = (entry?.swaps[meal.id] ?? "").trim();
      if (swap === "") continue;
      const fault = dish === "" ? "noDish" : swap.length > MENU_LIMITS.dish ? "tooLong" : null;
      if (fault) errors.swaps[kind.id] = { ...errors.swaps[kind.id], [meal.id]: fault };
    }
  }
  if (!anyDish) errors.menu = "noDishes";
  return errors;
}

/** Of the weeks given, those that hold this menu and are not closed, in the order given. */
export function assignedWeeks(menuId: string, weeks: AdminWeek[], menus: Map<string, string>): AdminWeek[] {
  return weeks.filter((week) => week.closedAt === null && menus.get(week.weekOf) === menuId);
}

/** The menus whose name, any dish or any swap contains the query, ignoring case, in the order given; an empty query lists all. */
export function filterMenus(menus: Menu[], query: string): Menu[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return menus;
  return menus.filter((menu) =>
    [menu.name, ...menu.dishes.flatMap((dish) => [dish.name, ...Object.values(dish.swaps)])].some((text) => text.toLowerCase().includes(wanted)),
  );
}

/** What a meal gets for a kind: its swap, else the dish; the first meal always gets the dish. The one rule every reader of a menu goes through. */
export function mealDish(dish: MenuDish, meal: ProductOption, first: boolean): string {
  return first ? dish.name : (dish.swaps[meal.id] ?? dish.name);
}

/** The menu as the page's table and the email's blocks draw it: one column per meal in position order, its dishes in kind order. */
export function menuColumns(product: ProductWithOptions, menu: Menu): { meal: ProductOption; dishes: { kind: string; name: string }[] }[] {
  const meals = menuOptions(product);
  return meals.map((meal, at) => ({ meal, dishes: menu.dishes.map((dish) => ({ kind: dish.kind, name: mealDish(dish, meal, at === 0) })) }));
}

/** A menu option's title (issue 325): `menu.mealTitle` filled with its name and detail; with no detail, its name. */
export function mealTitle(t: Translator, option: { name: string; detail?: string | null }): string {
  return option.detail ? t("menu.mealTitle", { name: option.name, detail: option.detail }) : option.name;
}

/**
 * One member's dishes on a menu (issue 243): the column of `menuColumns` for the meal the member picked, the pick whose type
 * is the one marked `menuTexts`; `[]` when the member has no such pick.
 */
export function memberDishes(product: ProductWithOptions, menu: Menu, picks: { typeName: string; optionName: string }[]): string[] {
  const type = menuTextsType(product);
  const pick = type && picks.find((candidate) => candidate.typeName === type.name);
  const column = menuColumns(product, menu).find((candidate) => candidate.meal.name === pick?.optionName);
  return column?.dishes.map((dish) => dish.name) ?? [];
}

/** The menu's dishes, in kind order, joined with `SEPARATOR`: one row of the menus list. */
export function menuLine(menu: Menu): string {
  return menu.dishes.map((dish) => dish.name).join(SEPARATOR);
}
