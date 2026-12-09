// Issue 325, AC6: the `menus` seed follows the menu options' rename; issue 321 loads its menus as dishes and swaps, in a database of this suite's own,
// `<test db>_menus_seed`, emptied before each test. That it runs alone, twice and stacked is db/seed.test.ts's. Without a
// reachable Postgres this skips locally and fails in CI (DEC-014).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../../src/adapters/pg-connect.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../../src/adapters/test-database.js";
import { upcomingWeeks } from "../../src/pickup-week.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../../src/products.js";
import { MENU_LIBRARY } from "../menu-library.js";
import { runSeed } from "../seed.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC6 (issue 325) — the menus seed against <test db>_menus_seed${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "menus_seed");
    pool = createPool(url);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  });

  it("AC6 (issue 325), issue 321: from an emptied database, every menu the seed makes has at least one dish, and every swap belongs to the Supper Club's second meal", async () => {
    await runSeed("menus", url);

    const meals = (
      await pool.query<{ id: string }>(
        `select o.id
           from options o
           join option_types t on t.id = o.option_type_id
           join products p on p.id = t.product_id
          where p.name = 'Supper Club' and t.menu_texts
          order by o.position, o.name`,
      )
    ).rows.map((row) => row.id);
    expect(meals).toHaveLength(2);

    const menus = (
      await pool.query<{ name: string; dishes: number }>(
        `select m.name, (select count(*)::int from menu_dishes d where d.menu_id = m.id) as dishes
           from menus m
          order by m.name`,
      )
    ).rows;
    expect(menus.length, "the seed makes menus").toBeGreaterThan(0);
    expect(menus.filter((menu) => menu.dishes === 0)).toEqual([]);

    const swapMeals = (await pool.query<{ option_id: string }>("select distinct option_id::text from menu_swaps")).rows.map((row) => row.option_id);
    expect(swapMeals, "the seed swaps at least one dish").not.toEqual([]);
    expect(swapMeals.filter((meal) => meal !== meals[1])).toEqual([]);
  });
});

// Issue 323, AC5: the menus seed loads `MENU_LIBRARY` in place of Lenny's four samples. Its dishes and swaps are
// `loadMenuLibrary`'s, which db/menu-library.test.ts's AC1 checks; here only the names and the two weeks.
describe.skipIf(!up)(`AC5 (issue 323) — the menus seed holds MENU_LIBRARY, against <test db>_menus_seed${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "menus_seed");
    pool = createPool(url);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  });

  it("AC5: from an emptied database, menus holds exactly the names in MENU_LIBRARY", async () => {
    await runSeed("menus", url);

    const names = (await pool.query<{ name: string }>("select name from menus order by name")).rows.map((r) => r.name);
    expect(names).toHaveLength(10);
    expect(names).toEqual(MENU_LIBRARY.map((menu) => menu.name).sort());
  });

  it("AC5: the first two of MENU_LIBRARY sit on the calendar's first two weeks, and no other menu is on a week", async () => {
    await runSeed("menus", url);

    const product = (
      await pool.query<{ id: string; first_pickup: string; cutoff_weekday: number; cutoff_time: string }>(
        `select id, to_char(first_pickup_date, 'YYYY-MM-DD') as first_pickup, cutoff_weekday, cutoff_time::text as cutoff_time
           from products where name = $1`,
        [SUPPER_CLUB_PRODUCT_NAME],
      )
    ).rows[0];
    expect(product, "the Supper Club product").toBeDefined();
    if (product === undefined) return;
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
    );

    const assigned = (
      await pool.query<{ week_of: string; name: string }>(
        `select to_char(w.week_of, 'YYYY-MM-DD') as week_of, m.name
           from week_menus w join menus m on m.id = w.menu_id
          order by w.week_of`,
      )
    ).rows;
    expect(assigned).toEqual(MENU_LIBRARY.slice(0, 2).map((menu, i) => ({ week_of: weeks[i]?.weekOf, name: menu.name })));
    expect(assigned).toHaveLength(2);
  });
});
