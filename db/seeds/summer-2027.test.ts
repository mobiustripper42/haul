// Issue 284 — the `summer-2027` seed, AC1–AC4. Every test runs against a database of this suite's own,
// `<test db>_summer_2027`, created if absent, migrated once, and emptied (every table but the migration ledger)
// before each test. Without a reachable Postgres they skip locally and fail in CI (DEC-014). The seed is run as
// `npm run db:seed:summer-2027` runs it, through `runSeed`. The rules every seed keeps (alone, twice, stacked, only
// its own rows) and the production criteria run in db/seed.test.ts.
//
// The product is found by `SUMMER_CSA_2027_PRODUCT_NAME` and the options by position: the names are Wording, checked
// at the hand-back. Dates and times are read as text, so `pg` hands back what Postgres stores rather than a JS Date.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../../src/adapters/pg-connect.js";
import { PostgresRepository } from "../../src/adapters/postgres-repository.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../../src/adapters/test-database.js";
import { firstPickup } from "../../src/pickup-week.js";
import { runSeed } from "../seed.js";
import { SUMMER_CSA_2027_PRODUCT_NAME } from "./summer-2027.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`issue 284 — the summer-2027 seed against <test db>_summer_2027${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;
  let repo: PostgresRepository;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "summer_2027");
    pool = createPool(url);
    repo = new PostgresRepository(url);
  });

  afterAll(async () => {
    await repo?.close();
    await pool?.end();
  });

  /** Every public table but the migration ledger, emptied. */
  beforeEach(async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    if (rows.length === 0) return;
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  });

  const seed = () => runSeed("summer-2027", url);

  /** Every product row, its season columns as text. */
  const products = async () =>
    (
      await pool.query<{
        id: string;
        name: string;
        billing: string;
        cap: number;
        first_pickup_date: string;
        last_pickup_date: string | null;
        cutoff_weekday: number;
        cutoff_time: string;
        pickup_first_offset: number;
        pickup_last_offset: number;
        sales_open: string | null;
        sales_close: string | null;
      }>(
        `select id, name, billing, cap, first_pickup_date::text as first_pickup_date,
                last_pickup_date::text as last_pickup_date, cutoff_weekday, cutoff_time::text as cutoff_time,
                pickup_first_offset, pickup_last_offset, sales_open::text as sales_open, sales_close::text as sales_close
           from products order by name`,
      )
    ).rows;

  /** The season's option types. */
  const optionTypes = async () =>
    (
      await pool.query<{ id: string; menu_texts: boolean }>(
        `select t.id, t.menu_texts
           from option_types t join products p on p.id = t.product_id
          where p.name = $1
          order by t.position, t.name`,
        [SUMMER_CSA_2027_PRODUCT_NAME],
      )
    ).rows;

  /** The season's options, in position order. */
  const options = async () =>
    (
      await pool.query<{ id: string; position: number; price_cents: number }>(
        `select o.id, o.position, o.price_cents
           from options o
           join option_types t on t.id = o.option_type_id
           join products p on p.id = t.product_id
          where p.name = $1
          order by o.position, o.name`,
        [SUMMER_CSA_2027_PRODUCT_NAME],
      )
    ).rows;

  it("AC1: from an emptied database, products holds one row, the season's, prepaid, cap 300, June 1 to October 31 2027, cutoff Monday at 24:00:00, pickup Tuesday (2 and 2), no sales window", async () => {
    await seed();

    expect(await products()).toEqual([
      {
        id: expect.any(String),
        name: SUMMER_CSA_2027_PRODUCT_NAME,
        billing: "prepaid",
        cap: 300,
        first_pickup_date: "2027-06-01",
        last_pickup_date: "2027-10-31",
        cutoff_weekday: 1,
        cutoff_time: "24:00:00",
        pickup_first_offset: 2,
        pickup_last_offset: 2,
        sales_open: null,
        sales_close: null,
      },
    ]);
  });

  it("AC2: the season has one option type, without menu texts, holding 79500 cents at position 1 and 39500 at position 2", async () => {
    await seed();

    expect((await optionTypes()).map(({ menu_texts }) => ({ menu_texts }))).toEqual([{ menu_texts: false }]);
    expect((await options()).map(({ position, price_cents }) => ({ position, price_cents }))).toEqual([
      { position: 1, price_cents: 79500 },
      { position: 2, price_cents: 39500 },
    ]);
  });

  it("AC3: read through the repository, the season's first pickup at 2027-01-01T12:00:00Z falls on its first pickup date", async () => {
    await seed();

    const product = await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME);
    expect(product).not.toBeNull();
    if (!product) return;

    expect(firstPickup(product, new Date("2027-01-01T12:00:00Z"), []).firstDay).toBe(product.firstPickupDate);
  });

  it("AC4: with cap edited to 10 and the position-2 option to 5500 cents, a re-run puts back 300 and 39500, and keeps the product's, the option type's and both options' ids", async () => {
    await seed();
    const [product] = await products();
    const types = await optionTypes();
    const before = await options();
    expect(product).toBeDefined();
    expect(types).toHaveLength(1);
    expect(before.map((o) => o.position)).toEqual([1, 2]);

    await pool.query("update products set cap = 10 where id = $1", [product?.id]);
    await pool.query("update options set price_cents = 5500 where id = $1", [before[1]?.id]);
    expect((await products())[0]?.cap).toBe(10);
    expect((await options())[1]?.price_cents).toBe(5500);

    await seed();

    expect(await products()).toEqual([expect.objectContaining({ id: product?.id, cap: 300 })]);
    expect(await optionTypes()).toEqual([expect.objectContaining({ id: types[0]?.id })]);
    expect(await options()).toEqual([
      { id: before[0]?.id, position: 1, price_cents: 79500 },
      { id: before[1]?.id, position: 2, price_cents: 39500 },
    ]);
  });
});
