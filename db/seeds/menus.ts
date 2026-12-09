/**
 * The `menus` seed (issue 140): the ten menus of `MENU_LIBRARY` (issue 323), the same ones production's `menu-library` loads,
 * as dishes and swaps by `loadMenuLibrary`. The first two are put on the calendar's first two weeks, worked out from now as
 * the admin calendar lists them; the others on none. It runs the `supper-club` seed first, which loads the kinds, so it needs
 * nothing else loaded. Re-runnable: the loader keeps a menu found by its name and puts its dishes and swaps back by upserts
 * that change nothing on a second run, and its assignments are replaced by the ones above.
 */
import type { Client } from "../../src/adapters/pg-connect.js";
import { upcomingWeeks } from "../../src/pickup-week.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../../src/products.js";
import { loadMenuLibrary } from "../menu-library.js";
import { seed as supperClub } from "./supper-club.js";

/** How many of the library's menus go on the calendar's first weeks, one each; the rest are on none. */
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

  const ids = await loadMenuLibrary(db);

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
