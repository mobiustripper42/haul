/**
 * Issue 323: Lenny's menus, one list read by the `menus` dev seed and by `menu-library` on production (db/seed.ts). It lives
 * outside `db/seeds/` because a file there must also be an npm script and a `SEEDS` key, which the production seed must not
 * be. A menu's name is its Herbivore main, then its Omnivore main, joined by " / ". Each dish is the Herbivore dish; an
 * `omnivore` is the swap for the Omnivore meal where it differs (DEC-070). Names are data, untranslated (DEC-027); Lenny
 * fixes a wrong one in the admin menu editor.
 */
import type { Client } from "../src/adapters/pg-connect.js";

/** A menu's dish for one kind, the kind found by its name; `omnivore` is the Omnivore meal's swap, where it differs. */
export type LibraryDish = { kind: string; dish: string; omnivore?: string };

const PROTEIN = "Protein Main";
const GRAIN = "Grain or Bread";
const VEGETABLE = "Vegetable Side";
const SALAD = "Salad";
const SOUP = "Soup or Stew";

export const MENU_LIBRARY: ReadonlyArray<{ name: string; dishes: readonly LibraryDish[] }> = [
  {
    name: "Butter Bean Fasolia / Beef Kafta",
    dishes: [
      { kind: PROTEIN, dish: "Butter Bean Fasolia", omnivore: "Beef Kafta" },
      { kind: GRAIN, dish: "Pita" },
      { kind: VEGETABLE, dish: "Za'atar Roasted Veggies with Tahini Sauce" },
      { kind: SALAD, dish: "Mixed Root Vegetable Pickles" },
      { kind: SOUP, dish: "Swiss Chard and Ditalini Soup" },
    ],
  },
  {
    name: "Vegan Red Beans / Cajun Red Beans and Smoked Sausage",
    dishes: [
      { kind: PROTEIN, dish: "Vegan Red Beans", omnivore: "Cajun Red Beans and Smoked Sausage" },
      { kind: GRAIN, dish: "Jasmine Rice, Meal Kit Style" },
      { kind: VEGETABLE, dish: "Sherry Braised Collard Greens" },
      { kind: SALAD, dish: "Cabbage Slaw" },
      { kind: SOUP, dish: "Potato Onion Soup" },
    ],
  },
  {
    name: "Chickpea Moussaka / Shish Tawook",
    dishes: [
      { kind: PROTEIN, dish: "Chickpea Moussaka", omnivore: "Shish Tawook" },
      { kind: GRAIN, dish: "Mujadra Two-Lentil Rice, Meal Kit Style" },
      { kind: VEGETABLE, dish: "Roasted/Grilled Winter Squash" },
      { kind: SALAD, dish: "Tabbouli" },
      { kind: SOUP, dish: "Butternut Squash Soup" },
    ],
  },
  {
    name: "Tofu Masala and Rice / Chicken Drumstick Pulao",
    dishes: [
      { kind: PROTEIN, dish: "Tofu Masala and Rice", omnivore: "Chicken Drumstick Pulao" },
      { kind: GRAIN, dish: "Chapati" },
      { kind: VEGETABLE, dish: "Vegan Creamed Spinach with coconut milk" },
      { kind: SALAD, dish: "Chickpea Chaat Salad" },
      { kind: SOUP, dish: "Home Style Dal" },
    ],
  },
  {
    name: "Celeriac Coconut Bake / Roasted Chicken Quarters",
    dishes: [
      { kind: PROTEIN, dish: "Celeriac Coconut Bake", omnivore: "Roasted Chicken Quarters" },
      { kind: GRAIN, dish: "Vermicelli Rice" },
      { kind: VEGETABLE, dish: "Tamarind Carrots" },
      { kind: SALAD, dish: "Shaved Fennel Salad" },
      { kind: SOUP, dish: "Red Lentil Soup" },
    ],
  },
  {
    name: "Ginger Sesame Tempeh / Ginger Sesame Chicken Stirfry",
    dishes: [
      { kind: PROTEIN, dish: "Ginger Sesame Tempeh", omnivore: "Ginger Sesame Chicken Stirfry" },
      { kind: GRAIN, dish: "Jasmine rice with scallions" },
      { kind: VEGETABLE, dish: "Stewed Napa Cabbage with Noodles" },
      { kind: SALAD, dish: "Thai peanut Carrot Salad" },
      { kind: SOUP, dish: "Tofu Coconut Stew" },
    ],
  },
  {
    name: "Celeriac Coconut Bake / Roasted Chicken Quarters (Mint and Lemon)",
    dishes: [
      { kind: PROTEIN, dish: "Celeriac Coconut Bake", omnivore: "Roasted Chicken Quarters" },
      { kind: GRAIN, dish: "Vermicelli Rice" },
      { kind: VEGETABLE, dish: "Tamarind Carrots" },
      { kind: SALAD, dish: "Shaved Fennel Salad" },
      { kind: SOUP, dish: "Red Lentil, Mint, and Lemon Soup" },
    ],
  },
  {
    name: "BBQ Tempeh / North Carolina Style Pulled Pork",
    dishes: [
      { kind: PROTEIN, dish: "BBQ Tempeh", omnivore: "North Carolina Style Pulled Pork" },
      { kind: GRAIN, dish: "Pita bread", omnivore: "Corn Bread" },
      { kind: VEGETABLE, dish: "Roasted Turnip and Celeriac" },
      { kind: SALAD, dish: "Cabbage Slaw" },
      { kind: SOUP, dish: "Hoppin John Soup" },
    ],
  },
  {
    name: "Smoky Lentil Sloppy Joe / Egg Shakshuka",
    dishes: [
      { kind: PROTEIN, dish: "Smoky Lentil Sloppy Joe", omnivore: "Egg Shakshuka" },
      { kind: GRAIN, dish: "Pita" },
      { kind: VEGETABLE, dish: "Za'atar Roasted Root Mix" },
      { kind: SALAD, dish: "Carrot Fennel Salad with Roasted Chickpeas", omnivore: "Carrot Fennel Salad with feta" },
      { kind: SOUP, dish: "Lentil Soup" },
    ],
  },
  {
    name: "Butter Bean Fasolia / Beef Kafta (Launch Menu)",
    dishes: [
      { kind: PROTEIN, dish: "Butter Bean Fasolia", omnivore: "Beef Kafta" },
      { kind: GRAIN, dish: "Pita Bread" },
      { kind: VEGETABLE, dish: "Roasted Winter Squash" },
      { kind: SALAD, dish: "Mixed Pickles" },
      { kind: SOUP, dish: "Ditalini Swiss Chard Soup" },
    ],
  },
];

/**
 * Loads `MENU_LIBRARY` as menus, dishes and swaps, on no week. Returns the menu ids, in list order.
 *
 * Each kind is found by its name and the Omnivore meal by its name in the option type marked `menu_texts`; either missing
 * throws, naming it, before any write. A menu is found by its name and kept (its id survives), its dishes and swaps put back
 * by upserts, and what the list no longer holds removed, so a second run writes nothing.
 */
export async function loadMenuLibrary(db: Client): Promise<string[]> {
  const kinds = new Map(
    (await db.query<{ id: string; name: string }>("select id, name from dish_kinds")).rows.map((row) => [row.name, row.id]),
  );
  const kindId = (name: string): string => {
    const found = kinds.get(name);
    if (found === undefined) throw new Error(`menu library: the kind of dish "${name}" is missing; load the kinds of dish first`);
    return found;
  };
  const omnivoreId = (
    await db.query<{ id: string }>(
      `select o.id from options o join option_types t on t.id = o.option_type_id
        where t.menu_texts and o.name = 'Omnivore' order by o.position, o.id limit 1`,
    )
  ).rows[0]?.id;
  if (omnivoreId === undefined) throw new Error('menu library: the menu option "Omnivore" is missing');

  const resolved = MENU_LIBRARY.map((menu) => ({
    name: menu.name,
    dishes: menu.dishes.map((entry) => ({ kindId: kindId(entry.kind), name: entry.dish, swap: entry.omnivore ?? null })),
  }));

  const ids: string[] = [];
  for (const menu of resolved) {
    const existing = await db.query<{ id: string }>("select id from menus where name = $1 order by created_at, id limit 1", [menu.name]);
    const id = existing.rows[0]?.id ?? (await db.query<{ id: string }>("insert into menus (name) values ($1) returning id", [menu.name])).rows[0]?.id;
    if (id === undefined) throw new Error("menu library: the menu insert returned no id");
    ids.push(id);
    const swaps = menu.dishes.flatMap((dish) => (dish.swap === null ? [] : [{ kindId: dish.kindId, name: dish.swap }]));
    // What the list no longer holds goes, swaps before the dishes they reference; what it holds is upserted, so a second run writes nothing.
    await db.query("delete from menu_swaps where menu_id = $1 and not exists (select 1 from unnest($2::uuid[]) as t(kind_id) where t.kind_id = menu_swaps.kind_id)", [
      id,
      swaps.map((swap) => swap.kindId),
    ]);
    await db.query("delete from menu_dishes where menu_id = $1 and kind_id <> all($2::uuid[])", [id, menu.dishes.map((dish) => dish.kindId)]);
    for (const dish of menu.dishes) {
      await db.query(
        `insert into menu_dishes (menu_id, kind_id, name) values ($1, $2, $3)
         on conflict (menu_id, kind_id) do update set name = excluded.name`,
        [id, dish.kindId, dish.name],
      );
    }
    for (const swap of swaps) {
      await db.query(
        `insert into menu_swaps (menu_id, kind_id, option_id, name) values ($1, $2, $3, $4)
         on conflict (menu_id, kind_id, option_id) do update set name = excluded.name`,
        [id, swap.kindId, omnivoreId, swap.name],
      );
    }
  }
  return ids;
}
