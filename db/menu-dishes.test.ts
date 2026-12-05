// Issue 321, AC10: the `menu_dishes` migration. The tables are checked in a database of this suite's own with every
// migration applied, `<test db>_menu_dishes_tables`; the menus from before the migration are checked in
// `<test db>_menu_dishes`, rebuilt from a temporary directory holding only the migrations before that one, as
// db/members-employee.test.ts does. That the three tables carry the audit trigger is src/adapters/postgres-product.test.ts's;
// that the supper-club seed loads the kinds is db/seeds/supper-club.test.ts's. Without a reachable Postgres they skip
// locally and fail in CI (DEC-014).
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../src/adapters/pg-connect.js";
import { ensureTestDatabase, migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../src/adapters/test-database.js";
import { migrate, MIGRATIONS_DIR } from "./migrate.js";
import { rebuildDatabase } from "./rebuild.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

const TABLES = ["dish_kinds", "menu_dishes", "menu_swaps"];

describe.skipIf(!up)(`AC10 (issue 321) — the tables${skipped}`, () => {
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    pool = createPool(await migrateTestDatabase(TEST_DATABASE_URL, "menu_dishes_tables"));
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("AC10 (issue 321): after migrate, dish_kinds, menu_dishes and menu_swaps exist and hold no rows", async () => {
    const counts: Record<string, number> = {};
    for (const table of TABLES) counts[table] = (await pool.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n ?? -1;
    expect(counts).toEqual({ dish_kinds: 0, menu_dishes: 0, menu_swaps: 0 });
  });

  it("AC10 (issue 321): their primary, unique and foreign keys are those in Interfaces, and no others", async () => {
    const { rows } = await pool.query<{ table_name: string; kind: string; columns: string[]; target: string | null; target_columns: string[] }>(
      `select c.conrelid::regclass::text as table_name,
              c.contype::text as kind,
              array(select a.attname::text
                      from unnest(c.conkey) with ordinality as k(n, i)
                      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n
                     order by k.i) as columns,
              case when c.contype = 'f' then c.confrelid::regclass::text end as target,
              array(select a.attname::text
                      from unnest(c.confkey) with ordinality as k(n, i)
                      join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n
                     order by k.i) as target_columns
         from pg_constraint c
        where c.contype in ('p', 'u', 'f') and c.conrelid::regclass::text = any($1::text[])`,
      [TABLES],
    );
    const keys = rows
      .map((row) => `${row.table_name} ${row.kind} (${row.columns.join(", ")})${row.target === null ? "" : ` -> ${row.target} (${row.target_columns.join(", ")})`}`)
      .sort();
    expect(keys).toEqual(
      [
        "dish_kinds p (id)",
        "dish_kinds u (name)",
        "dish_kinds u (position)",
        "menu_dishes p (menu_id, kind_id)",
        "menu_dishes f (menu_id) -> menus (id)",
        "menu_dishes f (kind_id) -> dish_kinds (id)",
        "menu_swaps p (menu_id, kind_id, option_id)",
        "menu_swaps f (menu_id, kind_id) -> menu_dishes (menu_id, kind_id)",
        "menu_swaps f (option_id) -> options (id)",
      ].sort(),
    );
  });

  it("AC10 (issue 321): menu_texts is gone", async () => {
    const { rows } = await pool.query<{ found: string | null }>("select to_regclass('public.menu_texts')::text as found");
    expect(rows).toEqual([{ found: null }]);
  });
});

describe.skipIf(!up)(`AC10 (issue 321) — menus from before the migration${skipped}`, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "haul-menu-dishes-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("AC10 (issue 321): the migration drops menu_texts, with its rows, while menus and week_menus keep theirs", async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql")).sort();
    const at = files.findIndex((file) => file.endsWith("_menu_dishes.sql"));
    expect(at, "no db/migrations/<timestamp>_menu_dishes.sql").toBeGreaterThanOrEqual(0);

    for (const file of files.slice(0, at)) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    const url = await ensureTestDatabase(TEST_DATABASE_URL, "menu_dishes");
    await rebuildDatabase(url, dir);

    const pool = createPool(url);
    try {
      const product = await pool.query<{ id: string }>(
        "insert into products (name, cap, first_pickup_date, cutoff_weekday, cutoff_time) values ('Supper Club', 50, '2027-01-03', 1, '24:00') returning id",
      );
      const productId = product.rows[0]?.id;
      const type = await pool.query<{ id: string }>("insert into option_types (product_id, name, position, menu_texts) values ($1, 'Which menu', 1, true) returning id", [productId]);
      const option = await pool.query<{ id: string }>("insert into options (option_type_id, name, price_cents, position) values ($1, 'Herbivore', 0, 1) returning id", [type.rows[0]?.id]);
      const menu = await pool.query<{ id: string }>("insert into menus (name) values ('Autumn harvest') returning id");
      const menuId = menu.rows[0]?.id;
      await pool.query("insert into menu_texts (menu_id, option_id, text) values ($1, $2, 'Squash soup')", [menuId, option.rows[0]?.id]);
      await pool.query("insert into week_menus (product_id, week_of, menu_id) values ($1, '2027-02-14', $2)", [productId, menuId]);
      const menusBefore = (await pool.query("select id, name, created_at, updated_at from menus")).rows;
      const weeksBefore = (await pool.query("select product_id, week_of::text, menu_id from week_menus")).rows;

      const file = files[at] ?? "";
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
      await migrate(url, dir);

      expect(menusBefore).toHaveLength(1);
      expect((await pool.query("select id, name, created_at, updated_at from menus")).rows).toEqual(menusBefore);
      expect((await pool.query("select product_id, week_of::text, menu_id from week_menus")).rows).toEqual(weeksBefore);
      expect((await pool.query<{ found: string | null }>("select to_regclass('public.menu_texts')::text as found")).rows).toEqual([{ found: null }]);
    } finally {
      await pool.end();
    }
  }, 20_000); // As db/members-employee.test.ts: a rebuild beside other suites' rebuilds has taken over 5 seconds (issue 94).
});
