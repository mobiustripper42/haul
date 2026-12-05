// Issue 325, AC6: the `menus` seed follows the menu options' rename, in a database of this suite's own,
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

  it("AC6 (issue 325): from an emptied database, every menu the seed makes holds a text for both of the Supper Club's menu options", async () => {
    await runSeed("menus", url);

    const menuOptions = (
      await pool.query<{ id: string }>(
        `select o.id
           from options o
           join option_types t on t.id = o.option_type_id
           join products p on p.id = t.product_id
          where p.name = 'Supper Club' and t.menu_texts
          order by o.position, o.name`,
      )
    ).rows.map((row) => row.id);
    expect(menuOptions).toHaveLength(2);

    const menus = (
      await pool.query<{ name: string; options: string[] }>(
        `select m.name, coalesce(array_agg(mt.option_id::text order by mt.option_id) filter (where mt.option_id is not null), '{}') as options
           from menus m
           left join menu_texts mt on mt.menu_id = m.id
          group by m.id, m.name
          order by m.name`,
      )
    ).rows;
    expect(menus.length, "the seed makes menus").toBeGreaterThan(0);
    const both = [...menuOptions].sort();
    expect(menus.filter((menu) => [...menu.options].sort().join() !== both.join())).toEqual([]);
  });
});
