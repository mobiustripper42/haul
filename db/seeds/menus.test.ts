// Issue 325, AC6: the `menus` seed follows the menu options' rename; issue 321 loads its menus as dishes and swaps, in a database of this suite's own,
// `<test db>_menus_seed`, emptied before each test. That it runs alone, twice and stacked is db/seed.test.ts's. Without a
// reachable Postgres this skips locally and fails in CI (DEC-014).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../../src/adapters/pg-connect.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../../src/adapters/test-database.js";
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
