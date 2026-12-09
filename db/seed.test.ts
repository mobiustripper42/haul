// Issue 21 — the dev seeds. AC7–AC10 need no database. AC1–AC6 run every seed against a database
// of this suite's own, `<test db>_seed`, created if absent, migrated once, emptied before each test.
// Without a reachable Postgres those skip locally and fail in CI (DEC-014).
//
// `createClient` and `createPool` are wrapped in spies that call through, so the AC8/AC9 tests can
// make any connection attempt fail loudly and prove the rejection came before one.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, createPool } from "../src/adapters/pg-connect.js";
import type * as PgConnect from "../src/adapters/pg-connect.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../src/adapters/test-database.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../src/products.js";
import { assertLocalUrl, runSeed, SEEDS } from "./seed.js";
import { SUMMER_CSA_2027_PRODUCT_NAME } from "./seeds/summer-2027.js";

vi.mock("../src/adapters/pg-connect.js", async (importOriginal) => {
  const actual = await importOriginal<typeof PgConnect>();
  return { ...actual, createClient: vi.fn(actual.createClient), createPool: vi.fn(actual.createPool) };
});

const actual = await vi.importActual<typeof PgConnect>("../src/adapters/pg-connect.js");
const createClientSpy = vi.mocked(createClient);
const createPoolSpy = vi.mocked(createPool);

const root = fileURLToPath(new URL("..", import.meta.url));

// Nothing listens on port 1, so even a seed that wrongly connected could not write anywhere.
const LOCAL_URL = "postgres://haul:haul@localhost:1/haul_dev";

const NON_LOCAL_HOSTS: Array<[string, string]> = [
  ["db.example.invalid", "postgres://haul:haul@db.example.invalid:5432/haul_dev"],
  ["127.0.0.2", "postgres://haul:haul@127.0.0.2:5434/haul_dev"],
  ["192.0.2.10", "postgres://haul:haul@192.0.2.10:5432/haul_dev"],
  ["localhost.example.invalid", "postgres://haul:haul@localhost.example.invalid:5432/haul_dev"],
];

const OVERRIDE_PARAMS: Array<[string, RegExp, string]> = [
  ["host", /\bhost\b/, "postgres://haul:haul@localhost:5434/haul_dev?host=db.example.invalid"],
  ["hostaddr", /hostaddr/, "postgres://haul:haul@localhost:5434/haul_dev?hostaddr=192.0.2.10"],
];

const LOCAL_URLS = [
  "postgres://haul:haul@localhost:5434/haul_dev",
  "postgres://haul:haul@127.0.0.1:5434/haul_dev",
  "postgres://haul:haul@[::1]:5434/haul_dev",
  "postgres://haul:haul@localhost:5434/haul_dev?application_name=seed",
];

/** Any attempt to open a connection throws, so a test sees it rather than a network wait. */
const forbidConnecting = () => {
  beforeEach(() => {
    createClientSpy.mockClear();
    createPoolSpy.mockClear();
    createClientSpy.mockImplementation(() => {
      throw new Error("createClient was called");
    });
    createPoolSpy.mockImplementation(() => {
      throw new Error("createPool was called");
    });
  });
  afterEach(() => {
    createClientSpy.mockImplementation(actual.createClient);
    createPoolSpy.mockImplementation(actual.createPool);
  });
};

const expectNoConnection = () => {
  expect(createClientSpy).not.toHaveBeenCalled();
  expect(createPoolSpy).not.toHaveBeenCalled();
};

describe("AC7 — every seed is named alike in package.json, SEEDS and db/seeds/", () => {
  const pkg = JSON.parse(readFileSync(`${root}/package.json`, "utf8")) as { scripts: Record<string, string> };
  const scripts = Object.keys(pkg.scripts)
    .map((key) => /^db:seed:(.+)$/.exec(key)?.[1])
    .filter((name): name is string => name !== undefined)
    .sort();
  const keys = Object.keys(SEEDS).sort();

  it("AC7: a db:seed:<name> script, a SEEDS key and a db/seeds/<name>.ts file name the same set", () => {
    const files = readdirSync(`${root}/db/seeds`)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => f.replace(/\.ts$/, ""))
      .sort();
    const missing = (from: string[], others: string[][]) => from.filter((n) => !others.every((o) => o.includes(n)));
    expect({
      "only some sources name these scripts": missing(scripts, [keys, files]),
      "only some sources name these SEEDS keys": missing(keys, [scripts, files]),
      "only some sources name these db/seeds/ files": missing(files, [scripts, keys]),
    }).toEqual({
      "only some sources name these scripts": [],
      "only some sources name these SEEDS keys": [],
      "only some sources name these db/seeds/ files": [],
    });
  });

  it("AC7: the set is not empty, and holds members", () => {
    expect(keys).toContain("members");
  });

  it("AC5 (issue 284): summer-2027 is named by a db:seed script, a SEEDS key and a db/seeds/ file", () => {
    const files = readdirSync(`${root}/db/seeds`)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => f.replace(/\.ts$/, ""));
    expect({
      script: scripts.includes("summer-2027"),
      key: keys.includes("summer-2027"),
      file: files.includes("summer-2027"),
    }).toEqual({ script: true, key: true, file: true });
  });

  it("AC7: each db:seed:<name> script runs `tsx db/seed.ts <name>`", () => {
    for (const name of scripts) {
      expect(pkg.scripts[`db:seed:${name}`], `db:seed:${name}`).toBe(`tsx db/seed.ts ${name}`);
    }
  });
});

describe("AC8 — runSeed with an unknown name", () => {
  forbidConnecting();

  it("AC8: rejects naming the unknown seed, without connecting", async () => {
    await expect(runSeed("no-such-seed", LOCAL_URL)).rejects.toThrow("no-such-seed");
    expectNoConnection();
  });
});

describe("AC9 — runSeed refuses a non-local URL before connecting", () => {
  forbidConnecting();

  it.each(NON_LOCAL_HOSTS)("AC9: assertLocalUrl throws naming the host %s", (host, url) => {
    expect(() => assertLocalUrl(url)).toThrow(host);
  });

  it.each(OVERRIDE_PARAMS)("AC9: assertLocalUrl throws naming the %s query parameter on a localhost URL", (_param, names, url) => {
    expect(() => assertLocalUrl(url)).toThrow(names);
  });

  it.each(NON_LOCAL_HOSTS)("AC9: runSeed('members') rejects naming the host %s, without connecting", async (host, url) => {
    await expect(runSeed("members", url)).rejects.toThrow(host);
    expectNoConnection();
  });

  it("issue 60: supper-club with the production flag passes the local-host guard and reaches createClient", async () => {
    await expect(runSeed("supper-club", "postgres://haul:haul@db.example.invalid:5432/haul", { production: true })).rejects.toThrow(
      "createClient was called",
    );
  });

  it("AC6 (issue 284): summer-2027 with the production flag passes the local-host guard and reaches createClient", async () => {
    await expect(runSeed("summer-2027", "postgres://haul:haul@db.example.invalid:5432/haul", { production: true })).rejects.toThrow(
      "createClient was called",
    );
  });

  it.each(OVERRIDE_PARAMS)(
    "AC9: runSeed('members') rejects naming the %s query parameter, without connecting",
    async (_param, names, url) => {
      await expect(runSeed("members", url)).rejects.toThrow(names);
      expectNoConnection();
    },
  );
});

describe("AC4 (issue 323) — --production runs supper-club, summer-2027 and menu-library, and no others", () => {
  forbidConnecting();

  const REMOTE_URL = "postgres://haul:haul@db.example.invalid:5432/haul";

  it("AC4 (issue 323): menu-library with the production flag passes the local-host guard and reaches createClient", async () => {
    await expect(runSeed("menu-library", REMOTE_URL, { production: true })).rejects.toThrow("createClient was called");
  });

  it.each(["members", "menus", "no-such-seed"])(
    "AC4 (issue 323): %s with the production flag is refused, naming the seeds it runs, without connecting",
    async (name) => {
      await expect(runSeed(name, REMOTE_URL, { production: true })).rejects.toThrow(/only supper-club, summer-2027, menu-library\./);
      expectNoConnection();
    },
  );

  it("AC4 (issue 323): menu-library without the production flag is refused as an unknown name is, without connecting", async () => {
    const refusal = async (name: string): Promise<string> => {
      try {
        await runSeed(name, LOCAL_URL);
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
      return "resolved";
    };
    const unknown = await refusal("no-such-seed");
    expect(await refusal("menu-library")).toBe(unknown.replaceAll("no-such-seed", "menu-library"));
    expectNoConnection();
  });
});

describe("AC10 — assertLocalUrl accepts a local URL", () => {
  it.each(LOCAL_URLS)("AC10: accepts %s", (url) => {
    expect(() => assertLocalUrl(url)).not.toThrow();
  });
});

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC1–AC6 — the seeds against <test db>_seed${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "seed");
    pool = actual.createPool(url);
  });

  afterAll(async () => {
    await pool?.end();
  });

  const publicTables = async (): Promise<string[]> =>
    (
      await pool.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' order by tablename",
      )
    ).rows.map((r) => r.tablename);

  const dataTables = async (): Promise<string[]> => (await publicTables()).filter((t) => t !== "_migrations");

  /** Every public table but the migration ledger, emptied. */
  const empty = async (): Promise<void> => {
    const tables = await dataTables();
    if (tables.length === 0) return;
    await pool.query(`truncate ${tables.map((t) => `"${t}"`).join(", ")} restart identity cascade`);
  };

  /** Every public table's whole contents, each row as JSON, in a stable order. */
  const snapshot = async (): Promise<Record<string, unknown[]>> => {
    const out: Record<string, unknown[]> = {};
    for (const table of await publicTables()) {
      const { rows } = await pool.query<{ rows: unknown[] }>(
        `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows from "${table}" t`,
      );
      out[table] = rows[0]?.rows ?? [];
    }
    return out;
  };

  const names = Object.keys(SEEDS).sort();

  it("AC1: from an emptied database, members holds eric@ocf.xx and lenny@ocf.xx, both with language en", async () => {
    await empty();
    await runSeed("members", url);
    const { rows } = await pool.query<{ email: string; language: string }>(
      "select email, language from members order by email",
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { email: "eric@ocf.xx", language: "en" },
        { email: "lenny@ocf.xx", language: "en" },
      ]),
    );
  });

  it("AC2: with lenny's language edited to es, members puts it back to en and keeps lenny's id", async () => {
    await empty();
    await runSeed("members", url);
    const before = await pool.query<{ id: string }>("select id from members where email = 'lenny@ocf.xx'");
    expect(before.rows).toHaveLength(1);
    await pool.query("update members set language = 'es' where email = 'lenny@ocf.xx'");

    await runSeed("members", url);

    const after = await pool.query<{ id: string; language: string }>(
      "select id, language from members where email = 'lenny@ocf.xx'",
    );
    expect(after.rows).toEqual([{ id: before.rows[0]?.id, language: "en" }]);
  });

  // Issue 10. Roles are read through to_jsonb so a missing column reads as null rather than erroring.
  const roles = async (): Promise<Array<{ email: string; role: string | null }>> =>
    (
      await pool.query<{ email: string; role: string | null }>(
        "select email, to_jsonb(m) ->> 'role' as role from members m where email in ('eric@ocf.xx', 'lenny@ocf.xx') order by email",
      )
    ).rows;

  it("AC8 (issue 10): from an emptied database, members makes lenny@ocf.xx an admin and eric@ocf.xx a member", async () => {
    await empty();
    await runSeed("members", url);
    expect(await roles()).toEqual([
      { email: "eric@ocf.xx", role: "member" },
      { email: "lenny@ocf.xx", role: "admin" },
    ]);
  });

  it("AC8 (issue 10): with lenny's role edited to member, members puts back admin and keeps lenny's id", async () => {
    await empty();
    await runSeed("members", url);
    const lenny = async () =>
      (
        await pool.query<{ id: string; role: string | null }>(
          "select id, to_jsonb(m) ->> 'role' as role from members m where email = 'lenny@ocf.xx'",
        )
      ).rows;
    const before = await lenny();
    expect(before).toEqual([{ id: expect.any(String), role: "admin" }]);
    await pool.query("update members set role = 'member' where email = 'lenny@ocf.xx'");
    expect(await lenny()).toEqual([{ id: before[0]?.id, role: "member" }]);

    await runSeed("members", url);

    expect(await lenny()).toEqual([{ id: before[0]?.id, role: "admin" }]);
  });

  // Issue 55's seeds: a fresh database seeds no unconfirmed member, so Create Account treats each as AC7 says.
  it("AC7 (issue 55): from an emptied database, every member the members seed writes has a first name, a last name, a phone and a confirmed email", async () => {
    await empty();
    await runSeed("members", url);
    const { rows } = await pool.query<{ email: string; named: boolean; surnamed: boolean; reachable: boolean; confirmed: boolean }>(
      `select email, first_name is not null as named, last_name is not null as surnamed, phone is not null as reachable,
              email_confirmed_at is not null as confirmed
         from members order by email`,
    );
    expect(rows.map((r) => r.email)).toEqual(expect.arrayContaining(["eric@ocf.xx", "lenny@ocf.xx"]));
    for (const { email, ...facts } of rows) {
      expect(facts, email).toEqual({ named: true, surnamed: true, reachable: true, confirmed: true });
    }
  });

  it("AC7 (issue 55): a member confirmed earlier keeps that time through a re-run of members", async () => {
    await empty();
    await runSeed("members", url);
    await pool.query("update members set email_confirmed_at = '2026-10-01T12:00:00Z' where email = 'eric@ocf.xx'");

    await runSeed("members", url);

    const { rows } = await pool.query("select email_confirmed_at from members where email = 'eric@ocf.xx'");
    expect(rows).toEqual([{ email_confirmed_at: new Date("2026-10-01T12:00:00Z") }]);
  });

  // Issue 56's seeds: Square refuses `.xx` addresses, so the members AC15's by-hand checks sign up as are on example.com.
  it("AC15 (issue 56): from an emptied database, members holds paid@, linked@ and duplicates@example.com, each confirmed, with a name and phone", async () => {
    await empty();
    await runSeed("members", url);
    const { rows } = await pool.query<{ email: string; named: boolean; surnamed: boolean; reachable: boolean; confirmed: boolean }>(
      `select email, first_name is not null as named, last_name is not null as surnamed, phone is not null as reachable,
              email_confirmed_at is not null as confirmed
         from members where email = any($1) order by email`,
      [["paid@example.com", "linked@example.com", "duplicates@example.com"]],
    );
    const facts = { named: true, surnamed: true, reachable: true, confirmed: true };
    expect(rows).toEqual([
      { email: "duplicates@example.com", ...facts },
      { email: "linked@example.com", ...facts },
      { email: "paid@example.com", ...facts },
    ]);
  });

  it("AC15 (issue 56): from an emptied database, members holds no linked@ocf.xx or duplicates@ocf.xx", async () => {
    await empty();
    await runSeed("members", url);
    const { rows } = await pool.query("select email from members where email in ('linked@ocf.xx', 'duplicates@ocf.xx')");
    expect(rows).toEqual([]);
  });

  describe("AC3 — every seed runs alone", () => {
    it.each(names)("AC3: from an emptied database, %s succeeds and leaves a row in at least one table", async (name) => {
      await empty();
      await expect(runSeed(name, url)).resolves.toBeUndefined();
      const counts: Record<string, number> = {};
      for (const table of await dataTables()) {
        const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from "${table}"`);
        counts[table] = rows[0]?.n ?? 0;
      }
      expect(Object.values(counts).some((n) => n > 0), JSON.stringify(counts)).toBe(true);
    });
  });

  describe("AC4 — every seed runs twice", () => {
    it.each(names)("AC4: %s run again succeeds and leaves every table exactly as after the first run", async (name) => {
      await empty();
      await runSeed(name, url);
      const first = await snapshot();

      await expect(runSeed(name, url)).resolves.toBeUndefined();

      expect(await snapshot()).toEqual(first);
    });
  });

  it("AC5: every seed in name order, then every seed in reverse name order, both succeed and the second pass changes no table", async () => {
    await empty();
    for (const name of names) await runSeed(name, url);
    const first = await snapshot();

    for (const name of [...names].reverse()) await runSeed(name, url);

    expect(await snapshot()).toEqual(first);
  });

  it("AC6: a member no seed names (outsider@example.com, es) is unchanged in every column after every seed runs", async () => {
    await empty();
    await pool.query("insert into members (email, language) values ('outsider@example.com', 'es')");
    const row = async () =>
      (await pool.query<{ row: unknown }>("select to_jsonb(m) as row from members m where email = 'outsider@example.com'"))
        .rows;
    const before = await row();
    expect(before).toHaveLength(1);

    for (const name of names) await runSeed(name, url);

    expect(await row()).toEqual(before);
  });

  describe("issue 60 — production's Supper Club configuration, written once", () => {
    it("AC8: the production flag on any seed but supper-club, summer-2027 and menu-library is refused, and writes nothing", async () => {
      await empty();
      await expect(runSeed("members", url, { production: true })).rejects.toThrow();
      expect((await pool.query("select 1 from members")).rows).toEqual([]);
    });

    it("AC7: with the Supper Club already present, supper-club --production is refused and leaves every table as it was", async () => {
      await empty();
      await runSeed("supper-club", url);
      await pool.query("update options set price_cents = 9900 where name = 'Portioned for 4'");
      const before = await snapshot();

      await expect(runSeed("supper-club", url, { production: true })).rejects.toThrow();

      expect(await snapshot()).toEqual(before);
    });

    it("issue 60: on an empty database, supper-club --production writes the product and its four options", async () => {
      await empty();
      await runSeed("supper-club", url, { production: true });
      const { rows } = await pool.query<{ name: string; price_cents: number }>(
        "select name, price_cents from options order by name",
      );
      expect(rows).toHaveLength(4);
      expect((await pool.query("select 1 from products")).rows).toHaveLength(1);
    });
  });

  describe("issue 284 — on production, each seed writes once, per product", () => {
    /** The names of the products present, sorted here so the order is JavaScript's, as on the expected side. */
    const productNames = async (): Promise<string[]> =>
      (await pool.query<{ name: string }>("select name from products")).rows.map((r) => r.name).sort();

    /** The season's options' prices, in position order. */
    const seasonPrices = async (): Promise<number[]> =>
      (
        await pool.query<{ price_cents: number }>(
          `select o.price_cents
             from options o
             join option_types t on t.id = o.option_type_id
             join products p on p.id = t.product_id
            where p.name = $1
            order by o.position, o.name`,
          [SUMMER_CSA_2027_PRODUCT_NAME],
        )
      ).rows.map((r) => r.price_cents);

    it("AC6 (issue 284): with the Supper Club seeded and a price since edited, summer-2027 --production resolves, writes the season and its two options, and every row already there reads as before", async () => {
      await empty();
      await runSeed("supper-club", url);
      await pool.query("update options set price_cents = 9900 where name = 'Portioned for 4'");
      const before = await snapshot();

      await expect(runSeed("summer-2027", url, { production: true })).resolves.toBeUndefined();

      expect(await productNames()).toEqual([SUPPER_CLUB_PRODUCT_NAME, SUMMER_CSA_2027_PRODUCT_NAME].sort());
      expect(await seasonPrices()).toHaveLength(2);
      const after = await snapshot();
      for (const [table, rows] of Object.entries(before)) {
        expect(after[table], table).toEqual(expect.arrayContaining(rows));
      }
    });

    it("AC7 (issue 284): with the season present, summer-2027 --production is refused and leaves every table as it was", async () => {
      await empty();
      await runSeed("summer-2027", url);
      expect(await productNames()).toEqual([SUMMER_CSA_2027_PRODUCT_NAME]);
      const before = await snapshot();

      await expect(runSeed("summer-2027", url, { production: true })).rejects.toThrow();

      expect(await snapshot()).toEqual(before);
    });

    it("AC7 (issue 284): with the Supper Club and the season present, supper-club --production is refused and leaves every table as it was", async () => {
      await empty();
      await runSeed("supper-club", url);
      await runSeed("summer-2027", url);
      expect(await productNames()).toEqual([SUPPER_CLUB_PRODUCT_NAME, SUMMER_CSA_2027_PRODUCT_NAME].sort());
      const before = await snapshot();

      await expect(runSeed("supper-club", url, { production: true })).rejects.toThrow();

      expect(await snapshot()).toEqual(before);
    });

    it("AC7 (issue 284): with the season alone, supper-club --production resolves and writes the Supper Club's product beside the season's", async () => {
      await empty();
      await runSeed("summer-2027", url);
      expect(await productNames()).toEqual([SUMMER_CSA_2027_PRODUCT_NAME]);

      await expect(runSeed("supper-club", url, { production: true })).resolves.toBeUndefined();

      expect(await productNames()).toEqual([SUPPER_CLUB_PRODUCT_NAME, SUMMER_CSA_2027_PRODUCT_NAME].sort());
    });
  });
});
