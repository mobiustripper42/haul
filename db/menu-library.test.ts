// Issue 323 — Lenny's menus as a library. AC6 checks the list itself, with no database. AC1–AC3 run `menu-library` through
// `runSeed` with `production`, against a database of this suite's own, `<test db>_menu_library`, emptied before each test.
// Every comparison is with `MENU_LIBRARY`, never with a typed name. Without a reachable Postgres those skip locally and fail
// in CI (DEC-014).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../src/adapters/pg-connect.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../src/adapters/test-database.js";
import { SEED_DISH_KINDS } from "../src/menus.js";
import { MENU_LIBRARY } from "./menu-library.js";
import { runSeed } from "./seed.js";

const byJson = (a: unknown, b: unknown): number => JSON.stringify(a).localeCompare(JSON.stringify(b));

describe("AC6 — the list itself is well formed", () => {
  it("AC6: MENU_LIBRARY holds ten menus, their names distinct", () => {
    const names = MENU_LIBRARY.map((menu) => menu.name);
    expect(names).toHaveLength(10);
    expect(new Set(names).size).toBe(10);
  });

  it("AC6: each menu names each kind of SEED_DISH_KINDS exactly once, and no other kind", () => {
    const expected = [...SEED_DISH_KINDS].sort();
    for (const menu of MENU_LIBRARY) {
      expect(menu.dishes.map((dish) => dish.kind).sort(), menu.name).toEqual(expected);
    }
  });
});

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC1–AC3 — menu-library with production, against <test db>_menu_library${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "menu_library");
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

  /** The named tables' whole contents, each row as JSON, in a stable order; every public table when none is named. */
  const snapshot = async (tables?: string[]): Promise<Record<string, unknown[]>> => {
    const names =
      tables ??
      (await pool.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public' order by tablename")).rows.map(
        (r) => r.tablename,
      );
    const out: Record<string, unknown[]> = {};
    for (const table of names) {
      const { rows } = await pool.query<{ rows: unknown[] }>(
        `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows from "${table}" t`,
      );
      out[table] = rows[0]?.rows ?? [];
    }
    return out;
  };

  /** The id of the Omnivore meal: the option so named in the option type marked `menu_texts`. */
  const omnivoreId = async (): Promise<string | undefined> =>
    (
      await pool.query<{ id: string }>(
        "select o.id from options o join option_types t on t.id = o.option_type_id where t.menu_texts and o.name = 'Omnivore'",
      )
    ).rows[0]?.id;

  describe("AC1 — production gets the ten menus and nothing else", () => {
    beforeEach(async () => {
      await runSeed("supper-club", url);
    });

    it("AC1: menus holds exactly the names in MENU_LIBRARY", async () => {
      await expect(runSeed("menu-library", url, { production: true })).resolves.toBeUndefined();

      const names = (await pool.query<{ name: string }>("select name from menus order by name")).rows.map((r) => r.name);
      expect(names).toHaveLength(10);
      expect(names).toEqual(MENU_LIBRARY.map((menu) => menu.name).sort());
    });

    it("AC1: each menu has one dish per kind of dish, found by name, holding its entry's dish", async () => {
      await expect(runSeed("menu-library", url, { production: true })).resolves.toBeUndefined();

      const short = await pool.query<{ name: string }>(
        `select m.name from menus m
          where (select count(*) from menu_dishes d where d.menu_id = m.id) <> (select count(*) from dish_kinds)`,
      );
      expect(short.rows, "menus without one dish per kind").toEqual([]);

      const dishes = (
        await pool.query<{ menu: string; kind: string; dish: string }>(
          `select m.name as menu, k.name as kind, d.name as dish
             from menu_dishes d join menus m on m.id = d.menu_id join dish_kinds k on k.id = d.kind_id`,
        )
      ).rows.sort(byJson);
      const expected = MENU_LIBRARY.flatMap((menu) => menu.dishes.map((entry) => ({ menu: menu.name, kind: entry.kind, dish: entry.dish }))).sort(
        byJson,
      );
      expect(dishes).toEqual(expected);
    });

    it("AC1: each entry with an omnivore has one swap for its kind, keyed to the Omnivore meal, and no other swap exists", async () => {
      const omnivore = await omnivoreId();
      expect(omnivore, "the supper-club seed's Omnivore meal").toBeDefined();

      await expect(runSeed("menu-library", url, { production: true })).resolves.toBeUndefined();

      const swaps = (
        await pool.query<{ menu: string; kind: string; option: string; swap: string }>(
          `select m.name as menu, k.name as kind, s.option_id::text as option, s.name as swap
             from menu_swaps s join menus m on m.id = s.menu_id join dish_kinds k on k.id = s.kind_id`,
        )
      ).rows.sort(byJson);
      const expected = MENU_LIBRARY.flatMap((menu) =>
        menu.dishes.flatMap((entry) =>
          entry.omnivore === undefined ? [] : [{ menu: menu.name, kind: entry.kind, option: omnivore, swap: entry.omnivore }],
        ),
      ).sort(byJson);
      expect(swaps).toEqual(expected);
    });

    it("AC1: week_menus gains no row", async () => {
      await expect(runSeed("menu-library", url, { production: true })).resolves.toBeUndefined();

      expect((await pool.query("select 1 from week_menus")).rows).toEqual([]);
    });
  });

  it("AC2: with one menu already present, menu-library with production throws naming menus, and menus, menu_dishes and menu_swaps are unchanged", async () => {
    await runSeed("supper-club", url);
    const menu = (await pool.query<{ id: string }>("insert into menus (name) values ('The farm''s own') returning id")).rows[0]?.id;
    const kind = (await pool.query<{ id: string }>("select id from dish_kinds order by position limit 1")).rows[0]?.id;
    await pool.query("insert into menu_dishes (menu_id, kind_id, name) values ($1, $2, 'A dish')", [menu, kind]);
    await pool.query("insert into menu_swaps (menu_id, kind_id, option_id, name) values ($1, $2, $3, 'A swap')", [menu, kind, await omnivoreId()]);
    const tables = ["menus", "menu_dishes", "menu_swaps"];
    const before = await snapshot(tables);

    await expect(runSeed("menu-library", url, { production: true })).rejects.toThrow(/menus is not empty/);

    expect(await snapshot(tables)).toEqual(before);
  });

  describe("AC3 — if something it needs is missing, it refuses and names it", () => {
    beforeEach(async () => {
      await runSeed("supper-club", url);
    });

    it("AC3: with a kind of dish the list names missing, menu-library with production throws naming it, and no row is written", async () => {
      const missing = SEED_DISH_KINDS[SEED_DISH_KINDS.length - 1] ?? "";
      expect((await pool.query("delete from dish_kinds where name = $1 returning id", [missing])).rows).toHaveLength(1);
      const before = await snapshot();

      await expect(runSeed("menu-library", url, { production: true })).rejects.toThrow(missing);

      expect(await snapshot()).toEqual(before);
    });

    it("AC3: with no option named Omnivore in the option type marked menu_texts, menu-library with production throws naming the meal, and no row is written", async () => {
      expect((await pool.query("update options set name = 'Carnivore' where name = 'Omnivore' returning id")).rows).toHaveLength(1);
      const before = await snapshot();

      await expect(runSeed("menu-library", url, { production: true })).rejects.toThrow(/Omnivore/);

      expect(await snapshot()).toEqual(before);
    });
  });
});
