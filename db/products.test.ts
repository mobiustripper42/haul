// Issue #53 — the products, option_types and options tables, AC6–AC10. Every test runs against a
// database of this suite's own, `<test db>_products`, created if absent and migrated once with every
// file in db/migrations/. Without a reachable Postgres they skip locally and fail in CI (DEC-014).
//
// AC6–AC9 work inside a transaction that is always rolled back, so nothing they insert outlives the
// test; each attempt sits in a savepoint of its own, rolled back after it, so one attempt's row or
// error never shapes the next. A refusal is asserted by its SQLSTATE, so a table or column that does
// not exist (42P01, 42703) is never mistaken for one. AC10 commits: it empties every table, then runs
// the seed as `npm run db:seed:supper-club` does.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "../src/adapters/pg-connect.js";
import type { Client } from "../src/adapters/pg-connect.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../src/adapters/test-database.js";
import { runSeed } from "./seed.js";

const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC6–AC10 — products, option_types and options against <test db>_products${skipped}`, () => {
  let url: string;
  let db: Client;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "products");
    db = createClient(url);
    await db.connect();
  });

  afterAll(async () => {
    await db?.end();
  });

  /** Runs `body` inside a transaction that is always rolled back. */
  const rolledBack = async (body: () => Promise<void>): Promise<void> => {
    await db.query("begin");
    try {
      await body();
    } finally {
      await db.query("rollback");
    }
  };

  /** Runs one statement in a savepoint, always rolled back to; returns the error's SQLSTATE, or "ok". */
  const attempt = async (sql: string, params: unknown[] = []): Promise<string> => {
    await db.query("savepoint attempt");
    try {
      await db.query(sql, params);
      return "ok";
    } catch (e) {
      return (e as { code?: string }).code ?? String(e);
    } finally {
      await db.query("rollback to savepoint attempt");
    }
  };

  type Product = { name: string; cap: number; cutoff_weekday: number };
  const PRODUCT: Product = { name: "Probe Box", cap: 5, cutoff_weekday: 3 };

  const insertProductSql =
    "insert into products (name, cap, first_pickup_date, cutoff_weekday, cutoff_time) values ($1, $2, '2027-02-07', $3, '12:00')";
  const productParams = (p: Partial<Product> = {}) => {
    const { name, cap, cutoff_weekday } = { ...PRODUCT, ...p };
    return [name, cap, cutoff_weekday];
  };

  /** A product committed to the open transaction; returns its id. */
  const product = async (name = PRODUCT.name): Promise<string> => {
    const { rows } = await db.query<{ id: string }>(`${insertProductSql} returning id`, productParams({ name }));
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("insert returned no id");
    return id;
  };

  /** An option type committed to the open transaction; returns its id. */
  const optionType = async (productId: string, name = "Probe Type"): Promise<string> => {
    const { rows } = await db.query<{ id: string }>(
      "insert into option_types (product_id, name, position) values ($1, $2, 1) returning id",
      [productId, name],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("insert returned no id");
    return id;
  };

  const insertOptionSql = "insert into options (option_type_id, name, price_cents, position) values ($1, $2, $3, 1)";

  describe("AC6 — price, cap and cutoff weekday", () => {
    it("AC6: refuses an option priced at -1 cents with a check violation, and accepts one priced at 0", async () => {
      await rolledBack(async () => {
        const type = await optionType(await product());
        expect(await attempt(insertOptionSql, [type, "Probe Option", -1])).toBe(CHECK_VIOLATION);
        expect(await attempt(insertOptionSql, [type, "Probe Option", 0])).toBe("ok");
      });
    });

    it("AC6: refuses a product with cap 0 with a check violation, and accepts cap 1", async () => {
      await rolledBack(async () => {
        expect(await attempt(insertProductSql, productParams({ cap: 0 }))).toBe(CHECK_VIOLATION);
        expect(await attempt(insertProductSql, productParams({ cap: 1 }))).toBe("ok");
      });
    });

    it.each([0, 8])("AC6: refuses a product with cutoff_weekday %i with a check violation", async (weekday) => {
      await rolledBack(async () => {
        expect(await attempt(insertProductSql, productParams({ cutoff_weekday: weekday }))).toBe(CHECK_VIOLATION);
      });
    });

    it.each([1, 7])("AC6: accepts a product with cutoff_weekday %i", async (weekday) => {
      await rolledBack(async () => {
        expect(await attempt(insertProductSql, productParams({ cutoff_weekday: weekday }))).toBe("ok");
      });
    });
  });

  describe("AC7 — a blank name", () => {
    const BLANKS: Array<[string, string]> = [
      ["''", ""],
      ["'   '", "   "],
    ];

    it.each(BLANKS)("AC7: products refuses the name %s with a check violation", async (_shown, blank) => {
      await rolledBack(async () => {
        expect(await attempt(insertProductSql, productParams({ name: blank }))).toBe(CHECK_VIOLATION);
      });
    });

    it.each(BLANKS)("AC7: option_types refuses the name %s with a check violation", async (_shown, blank) => {
      await rolledBack(async () => {
        const productId = await product();
        expect(
          await attempt("insert into option_types (product_id, name, position) values ($1, $2, 1)", [productId, blank]),
        ).toBe(CHECK_VIOLATION);
      });
    });

    it.each(BLANKS)("AC7: options refuses the name %s with a check violation", async (_shown, blank) => {
      await rolledBack(async () => {
        const type = await optionType(await product());
        expect(await attempt(insertOptionSql, [type, blank, 0])).toBe(CHECK_VIOLATION);
      });
    });

    // Issue 325, AC1: an option's second word may be absent, never blank.
    it.each(BLANKS)("AC1 (issue 325): options refuses the detail %s with a check violation, and accepts Vegan and none", async (_shown, blank) => {
      const insertWithDetailSql = "insert into options (option_type_id, name, price_cents, position, detail) values ($1, $2, 0, 1, $3)";
      await rolledBack(async () => {
        const type = await optionType(await product());
        expect(await attempt(insertWithDetailSql, [type, "Probe Option", blank])).toBe(CHECK_VIOLATION);
        expect(await attempt(insertWithDetailSql, [type, "Probe Option", "Vegan"])).toBe("ok");
        expect(await attempt(insertWithDetailSql, [type, "Probe Option", null])).toBe("ok");
      });
    });

    it("AC7: the name column of each of the three tables is of the one nonblank_text domain", async () => {
      const { rows } = await db.query<{ table_name: string; domain_name: string | null }>(
        `select table_name, domain_name from information_schema.columns
          where table_schema = 'public' and column_name = 'name'
            and table_name in ('products', 'option_types', 'options')
          order by table_name`,
      );
      expect(rows).toEqual([
        { table_name: "option_types", domain_name: "nonblank_text" },
        { table_name: "options", domain_name: "nonblank_text" },
        { table_name: "products", domain_name: "nonblank_text" },
      ]);
    });
  });

  describe("AC8 — names unique under their parent", () => {
    it("AC8: refuses a second product with the same name with a unique violation", async () => {
      await rolledBack(async () => {
        await product("Probe Box");
        expect(await attempt(insertProductSql, productParams({ name: "Probe Box" }))).toBe(UNIQUE_VIOLATION);
      });
    });

    it("AC8: refuses a second option type with the same name in one product, and accepts that name in another product", async () => {
      await rolledBack(async () => {
        const first = await product("Probe Box");
        const second = await product("Probe Crate");
        await optionType(first, "Size");
        const sql = "insert into option_types (product_id, name, position) values ($1, 'Size', 2)";
        expect(await attempt(sql, [first])).toBe(UNIQUE_VIOLATION);
        expect(await attempt(sql, [second])).toBe("ok");
      });
    });

    it("AC8: refuses a second option with the same name in one option type, and accepts that name in another option type", async () => {
      await rolledBack(async () => {
        const productId = await product();
        const size = await optionType(productId, "Size");
        const preference = await optionType(productId, "Preference");
        await db.query(insertOptionSql, [size, "Standard", 0]);
        expect(await attempt(insertOptionSql, [size, "Standard", 0])).toBe(UNIQUE_VIOLATION);
        expect(await attempt(insertOptionSql, [preference, "Standard", 0])).toBe("ok");
      });
    });
  });

  describe("AC9 — a parent with children is not deleted", () => {
    it("AC9: refuses deleting a product that has an option type, with a foreign key violation", async () => {
      await rolledBack(async () => {
        const productId = await product();
        await optionType(productId);
        expect(await attempt("delete from products where id = $1", [productId])).toBe(FOREIGN_KEY_VIOLATION);
      });
    });

    it("AC9: refuses deleting an option type that has an option, with a foreign key violation", async () => {
      await rolledBack(async () => {
        const type = await optionType(await product());
        await db.query(insertOptionSql, [type, "Probe Option", 0]);
        expect(await attempt("delete from option_types where id = $1", [type])).toBe(FOREIGN_KEY_VIOLATION);
      });
    });
  });

  // Issue 282: the fields that make a product a season, and the three refusals the table makes whoever writes the row.
  // Each attempt is a product whose first pickup is FIRST_PICKUP, naming only the season columns it is given.
  describe("AC1–AC4 (issue 282) — a product's season fields", () => {
    const FIRST_PICKUP = "2027-02-07";
    type Season = { billing?: string | null; last_pickup_date?: string | null; sales_open?: string | null; sales_close?: string | null };

    /** One product insert naming the columns of `season` and no other season column, in a savepoint; its SQLSTATE, or "ok". */
    const insertSeason = (season: Season): Promise<string> => {
      const columns = Object.keys(season);
      return attempt(
        `insert into products (name, cap, first_pickup_date, cutoff_weekday, cutoff_time${columns.map((column) => `, ${column}`).join("")})
         values ('Probe Season', 5, '${FIRST_PICKUP}', 3, '12:00'${columns.map((_, i) => `, $${i + 1}`).join("")})`,
        Object.values(season),
      );
    };

    it("AC1: billing is a text column, not null, defaulting to 'weekly'", async () => {
      const { rows } = await db.query<{ data_type: string; is_nullable: string; column_default: string | null }>(
        `select data_type, is_nullable, column_default from information_schema.columns
          where table_schema = 'public' and table_name = 'products' and column_name = 'billing'`,
      );
      expect(rows).toEqual([{ data_type: "text", is_nullable: "NO", column_default: "'weekly'::text" }]);
    });

    it("AC1: a product inserted naming no billing reads weekly", async () => {
      await rolledBack(async () => {
        const id = await product();
        const { rows } = await db.query<{ billing: string }>("select billing from products where id = $1", [id]);
        expect(rows).toEqual([{ billing: "weekly" }]);
      });
    });

    it.each(["monthly", "Weekly", ""])("AC1: refuses billing %j with a check violation", async (billing) => {
      await rolledBack(async () => {
        expect(await insertSeason({ billing, last_pickup_date: "2027-10-31" })).toBe(CHECK_VIOLATION);
      });
    });

    it.each(["weekly", "prepaid"])("AC1: accepts billing %j", async (billing) => {
      await rolledBack(async () => {
        expect(await insertSeason({ billing, last_pickup_date: "2027-10-31" })).toBe("ok");
      });
    });

    it.each([null, FIRST_PICKUP, "2027-10-31"])("AC2: accepts last_pickup_date %j, null or on or after first_pickup_date", async (last) => {
      await rolledBack(async () => {
        expect(await insertSeason({ last_pickup_date: last })).toBe("ok");
      });
    });

    it("AC2: refuses a last_pickup_date the day before first_pickup_date with a check violation", async () => {
      await rolledBack(async () => {
        expect(await insertSeason({ last_pickup_date: "2027-02-06" })).toBe(CHECK_VIOLATION);
      });
    });

    it("AC3: a prepaid product with no last_pickup_date is refused with a check violation; with one it is accepted", async () => {
      await rolledBack(async () => {
        expect(await insertSeason({ billing: "prepaid", last_pickup_date: null })).toBe(CHECK_VIOLATION);
        expect(await insertSeason({ billing: "prepaid" })).toBe(CHECK_VIOLATION);
        expect(await insertSeason({ billing: "prepaid", last_pickup_date: "2027-10-31" })).toBe("ok");
      });
    });

    it("AC3: a weekly product with a last_pickup_date is accepted", async () => {
      await rolledBack(async () => {
        expect(await insertSeason({ billing: "weekly", last_pickup_date: "2027-10-31" })).toBe("ok");
      });
    });

    it("AC4: sales_open and sales_close are timestamptz", async () => {
      const { rows } = await db.query<{ column_name: string; data_type: string }>(
        `select column_name, data_type from information_schema.columns
          where table_schema = 'public' and table_name = 'products' and column_name in ('sales_open', 'sales_close')
          order by column_name`,
      );
      expect(rows).toEqual([
        { column_name: "sales_close", data_type: "timestamp with time zone" },
        { column_name: "sales_open", data_type: "timestamp with time zone" },
      ]);
    });

    it.each<[string, Season]>([
      ["both null", { sales_open: null, sales_close: null }],
      ["sales_open alone", { sales_open: "2027-03-01T05:00:00Z" }],
      ["sales_close alone", { sales_close: "2027-06-01T04:00:00Z" }],
      ["sales_open a microsecond before sales_close", { sales_open: "2027-03-01T05:00:00Z", sales_close: "2027-03-01T05:00:00.000001Z" }],
    ])("AC4: accepts %s", async (_shown, season) => {
      await rolledBack(async () => {
        expect(await insertSeason(season)).toBe("ok");
      });
    });

    it.each<[string, Season]>([
      ["sales_open equal to sales_close", { sales_open: "2027-03-01T05:00:00Z", sales_close: "2027-03-01T05:00:00Z" }],
      ["sales_open after sales_close", { sales_open: "2027-06-01T04:00:00Z", sales_close: "2027-03-01T05:00:00Z" }],
    ])("AC4: refuses %s with a check violation", async (_shown, season) => {
      await rolledBack(async () => {
        expect(await insertSeason(season)).toBe(CHECK_VIOLATION);
      });
    });
  });

  // Issue 283: a product's pickup days, day counts from its week's Sunday. A row that names neither is the Sunday and the
  // Monday after, so the Supper Club's row is right the moment the migration runs.
  describe("AC5 (issue 283) — a product's pickup days", () => {
    it("AC5: pickup_first_offset and pickup_last_offset are smallint, not null, defaulting to 0 and 1", async () => {
      const { rows } = await db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
        `select column_name, data_type, is_nullable, column_default from information_schema.columns
          where table_schema = 'public' and table_name = 'products' and column_name in ('pickup_first_offset', 'pickup_last_offset')
          order by column_name`,
      );
      expect(rows).toEqual([
        { column_name: "pickup_first_offset", data_type: "smallint", is_nullable: "NO", column_default: "0" },
        { column_name: "pickup_last_offset", data_type: "smallint", is_nullable: "NO", column_default: "1" },
      ]);
    });

    it("AC5: a product inserted naming neither reads 0 and 1", async () => {
      await rolledBack(async () => {
        const id = await product();
        const { rows } = await db.query<{ pickup_first_offset: number; pickup_last_offset: number }>(
          "select pickup_first_offset, pickup_last_offset from products where id = $1",
          [id],
        );
        expect(rows).toEqual([{ pickup_first_offset: 0, pickup_last_offset: 1 }]);
      });
    });
  });

  it("AC10: from an emptied database, the seed's first run writes one insert row to audit_log for each row it makes in the three tables", async () => {
    const { rows: tables } = await db.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    await db.query(`truncate ${tables.map((t) => `"${t.tablename}"`).join(", ")} restart identity cascade`);

    await runSeed("supper-club", url);

    for (const table of ["products", "option_types", "options"]) {
      // Sorted here rather than in SQL, where uuid and text order can differ.
      const made = (await db.query<{ id: string }>(`select id::text as id from "${table}"`)).rows.map((r) => r.id).sort();
      const audited = (
        await db.query<{ id: string }>(
          "select row_key ->> 'id' as id from audit_log where table_name = $1 and operation = 'insert'",
          [table],
        )
      ).rows
        .map((r) => r.id)
        .sort();
      expect(made.length, `${table} holds a row after the seed`).toBeGreaterThan(0);
      expect(audited, table).toEqual(made);
    }
  });
});
