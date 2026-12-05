/**
 * The `menus` seed (issue 140): Lenny's four sample menus (`docs/sources/2026-10-24-lenny-answers.md:42`), loaded as
 * dishes and swaps (issue 321): each line maps to a kind by its place, since all four are in kind order; the Herbivore
 * line is the dish, and an Omnivore line that differs is the swap. The first two are put on the calendar's first two weeks,
 * worked out from now as the admin calendar lists them; the others on none. It runs the `supper-club` seed first, which loads
 * the kinds, so it needs nothing else loaded. Re-runnable: a menu is found by its name and kept (its id survives), its
 * dishes and swaps put back by upserts that change nothing on a second run, and its assignments replaced by the ones above.
 */
import type { Client } from "../../src/adapters/pg-connect.js";
import { upcomingWeeks } from "../../src/pickup-week.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../../src/products.js";
import { seed as supperClub } from "./supper-club.js";

/** A line: the Herbivore dish, and the Omnivore dish where it differs. */
type Line = readonly [dish: string, omnivore?: string];

/** Each menu's five lines, one per kind in kind order. */
const MENUS: ReadonlyArray<{ name: string; lines: readonly Line[] }> = [
  {
    name: "Cajun red beans",
    lines: [
      ["Vegan Cajun Red Beans", "Cajun Red Beans and Smoked Sausage"],
      ["Jasmine Rice (uncooked with instructions)"],
      ["Sherry Braised Vegan Collard Greens"],
      ["Cabbage Slaw"],
      ["Potato Onion Soup"],
    ],
  },
  {
    name: "Shakshuka",
    lines: [
      ["Ful Maddamas", "Egg Shakshuka"],
      ["Pita"],
      ["Za'atar Roasted Root Mix"],
      ["Carrot Fennel Salad with roasted chickpeas", "Carrot Fennel Salad with feta"],
      ["Lentil Soup"],
    ],
  },
  {
    name: "Shish tawook",
    lines: [
      ["Lebanese Chickpea Moussaka", "Shish Tawook Chicken Skewers"],
      ["Mujadara Rice and Lentils with Onions (uncooked with instructions)"],
      ["Roasted/Grilled Squash"],
      ["Shredded Carrot and Walnut Salad with Sumac"],
      ["Butternut Squash Soup"],
    ],
  },
  {
    name: "Chicken pulao",
    lines: [
      ["Chana Masala and Rice", "Chicken Drumstick Pulao"],
      ["Chapati"],
      ["Vegan Creamed Spinach"],
      ["Chickpea Chaat Salad with coconut shreds"],
      ["Home Style Chana Dal"],
    ],
  },
];

/** How many of the menus above go on the calendar's first weeks, one each; the rest are on none. */
const ASSIGNED = 2;

export async function seed(db: Client): Promise<void> {
  await supperClub(db);

  const product = (
    await db.query<{ id: string; first_pickup: string; cutoff_weekday: number; cutoff_time: string }>(
      `select id, to_char(first_pickup_date, 'YYYY-MM-DD') as first_pickup, cutoff_weekday, cutoff_time::text as cutoff_time
         from products where name = $1`,
      [SUPPER_CLUB_PRODUCT_NAME],
    )
  ).rows[0];
  if (product === undefined) throw new Error("menus seed: the Supper Club product is missing");

  const options = await db.query<{ id: string; name: string }>(
    `select o.id, o.name
       from options o join option_types t on t.id = o.option_type_id
      where t.product_id = $1 and t.menu_texts`,
    [product.id],
  );
  const optionId = (name: string): string => {
    const found = options.rows.find((row) => row.name === name)?.id;
    if (found === undefined) throw new Error(`menus seed: the menu option "${name}" is missing`);
    return found;
  };

  const kinds = (await db.query<{ id: string }>("select id from dish_kinds order by position")).rows.map((row) => row.id);
  const omnivore = optionId("Omnivore");

  const ids: string[] = [];
  for (const menu of MENUS) {
    const existing = await db.query<{ id: string }>("select id from menus where name = $1 order by created_at, id limit 1", [menu.name]);
    const id = existing.rows[0]?.id ?? (await db.query<{ id: string }>("insert into menus (name) values ($1) returning id", [menu.name])).rows[0]?.id;
    if (id === undefined) throw new Error("menus seed: the menu insert returned no id");
    ids.push(id);
    const dishes = menu.lines.map(([dish, swap], at) => ({ kindId: kinds[at] ?? "", name: dish, swap: swap ?? null }));
    if (dishes.some((dish) => dish.kindId === "")) throw new Error(`menus seed: "${menu.name}" has more lines than the ${kinds.length} kinds`);
    const swaps = dishes.flatMap((dish) => (dish.swap === null ? [] : [{ kindId: dish.kindId, name: dish.swap }]));
    // What the seed no longer holds goes, swaps before the dishes they reference; what it holds is upserted, so a second run writes nothing.
    await db.query("delete from menu_swaps where menu_id = $1 and not exists (select 1 from unnest($2::uuid[]) as t(kind_id) where t.kind_id = menu_swaps.kind_id)", [
      id,
      swaps.map((swap) => swap.kindId),
    ]);
    await db.query("delete from menu_dishes where menu_id = $1 and kind_id <> all($2::uuid[])", [id, dishes.map((dish) => dish.kindId)]);
    for (const dish of dishes) {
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
        [id, swap.kindId, omnivore, swap.name],
      );
    }
  }

  const weeks = upcomingWeeks(
    {
      id: product.id,
      name: SUPPER_CLUB_PRODUCT_NAME,
      cap: 0,
      firstPickupDate: product.first_pickup,
      cutoffWeekday: product.cutoff_weekday,
      cutoffTime: product.cutoff_time,
      optionTypes: [],
    },
    new Date(),
    [],
  ).slice(0, ASSIGNED);
  const target = weeks.map((week, i) => ({ weekOf: week.weekOf, menuId: ids[i] ?? "" }));

  // Its own menus' assignments are replaced: any other week they were on goes.
  await db.query(
    `delete from week_menus
      where menu_id = any($1::uuid[])
        and not exists (select 1 from unnest($2::date[], $3::uuid[]) as t(week_of, menu_id)
                         where t.week_of = week_menus.week_of and t.menu_id = week_menus.menu_id and week_menus.product_id = $4)`,
    [ids, target.map((row) => row.weekOf), target.map((row) => row.menuId), product.id],
  );
  for (const { weekOf, menuId } of target) {
    await db.query(
      `insert into week_menus (product_id, week_of, menu_id) values ($1, $2::date, $3)
       on conflict (product_id, week_of) do update set menu_id = excluded.menu_id`,
      [product.id, weekOf, menuId],
    );
  }
}
