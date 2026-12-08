// Issue 285, AC15 — the `summer-2027-share-holder` seed: one held share of the season, so the sold-out card can be reached
// by hand with the cap set to 1 by SQL. Every test runs against a database of this suite's own,
// `<test db>_summer_2027_share_holder`, created if absent, migrated once, and emptied (every table but the migration
// ledger) before each test. Without a reachable Postgres they skip locally and fail in CI (DEC-014). The seed is run as
// `npm run db:seed:summer-2027-share-holder` runs it, through `runSeed`. The rules every seed keeps (alone, twice,
// stacked, only its own rows) run in db/seed.test.ts.
//
// Held shares are counted by the repository as built by default, where a comped subscription holds no share
// (`countHeldSpots` in src/adapters/postgres-repository.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../../src/adapters/pg-connect.js";
import { PostgresRepository } from "../../src/adapters/postgres-repository.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../../src/adapters/test-database.js";
import { firstWeek } from "../../src/pickup-week.js";
import { runSeed } from "../seed.js";
import { SUMMER_CSA_2027_PRODUCT_NAME } from "./summer-2027.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
/** Issue 292: the holder's subscription, by the fixed id the seed writes it under. */
const HOLDER_SUBSCRIPTION_ID = "5eed2000-0000-4000-8000-000000000001";
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`issue 285 — the summer-2027-share-holder seed against <test db>_summer_2027_share_holder${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;
  let repo: PostgresRepository;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "summer_2027_share_holder");
    pool = createPool(url);
    repo = new PostgresRepository(url);
  });

  afterAll(async () => {
    await repo?.close();
    await pool?.end();
  });

  /** Every public table but the migration ledger, emptied. */
  const empty = async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    if (rows.length === 0) return;
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  };

  beforeEach(empty);

  /** The cap the `summer-2027` seed writes, read from an emptied database it alone has run on. */
  const summer2027Cap = async (): Promise<number | undefined> => {
    await runSeed("summer-2027", url);
    const cap = (await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME))?.cap;
    await empty();
    return cap;
  };

  it("AC15: from an emptied database, the season's product holds one share", async () => {
    await runSeed("summer-2027-share-holder", url);

    const season = await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME);
    expect(season).not.toBeNull();
    expect(season ? await repo.countHeldSpots(season.id) : undefined).toBe(1);
  });

  it("AC15: the season's cap is the one the summer-2027 seed writes", async () => {
    const cap = await summer2027Cap();
    expect(cap).toBeDefined();

    await runSeed("summer-2027-share-holder", url);

    expect((await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME))?.cap).toBe(cap);
  });

  // Issue 292, AC10: the holder is one the app counts as a share holder: a paid ledger row for the season's first week and a
  // Full share pick, so listSubscribers returns them with that size. A second run changing nothing is db/seed.test.ts's.
  it("AC10 (issue 292): the holder has a paid ledger row for the season's first week, and listSubscribers returns them, active, with a Full share", async () => {
    await runSeed("summer-2027-share-holder", url);

    const season = await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME);
    if (!season) throw new Error("the seed left no season");
    const ledger = await pool.query<{ week: string; status: string }>(
      "select to_char(pickup_date, 'YYYY-MM-DD') as week, status from ledger where subscription_id = $1",
      [HOLDER_SUBSCRIPTION_ID],
    );
    const holder = (await repo.listSubscribers(season.id)).find((row) => row.subscriptionId === HOLDER_SUBSCRIPTION_ID);

    expect(ledger.rows).toEqual([{ week: firstWeek(season), status: "paid" }]);
    expect(holder && { status: holder.status, options: holder.options }).toEqual({ status: "active", options: [{ typeName: "Share size", optionName: "Full share" }] });
  });
});
