// Issue 292, AC12 — the `season-now` seed: a season running on the day it runs, with one share holder, so the season's member
// pages can be checked by hand on any day. Every test runs against a database of this suite's own, `<test db>_season_now`,
// created if absent, migrated once, and emptied (every table but the migration ledger) before each test. Without a reachable
// Postgres they skip locally and fail in CI (DEC-014). The seed is run as `npm run db:seed:season-now` runs it, through
// `runSeed`. The rules every seed keeps (alone, twice on one day, stacked, only its own rows) run in db/seed.test.ts.
//
// The seed reads the clock with `new Date()` and runs in this process, so these fix it with Date-only fake timers, as
// db/seeds/account-weeks.test.ts does.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPool } from "../../src/adapters/pg-connect.js";
import { PostgresRepository } from "../../src/adapters/postgres-repository.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../../src/adapters/test-database.js";
import { addDays, firstWeek } from "../../src/pickup-week.js";
import type { ProductWithOptions } from "../../src/products.js";
import { currentSeason } from "../../src/season.js";
import { runSeed } from "../seed.js";
import { SUMMER_CSA_2027_PRODUCT_NAME } from "./summer-2027.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

const NAME = "Season Now (dev)";
const HOLDER_EMAIL = "share.now@example.com";

/** Tuesday, December 8, 2026, 22:30 in Cleveland, already December 9 in UTC: the run day D is Cleveland's December 8. */
const D_INSTANT = new Date("2026-12-09T03:30:00.000Z");
const D = "2026-12-08";
/** A week later, noon in Cleveland: D′ is December 15, whose season starts a week later, so its first week is another. */
const D2_INSTANT = new Date("2026-12-15T17:00:00.000Z");
const D2 = "2026-12-15";

describe.skipIf(!up)(`issue 292 — the season-now seed against <test db>_season_now${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;
  let repo: PostgresRepository;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "season_now");
    pool = createPool(url);
    repo = new PostgresRepository(url);
  });

  afterAll(async () => {
    await repo?.close();
    await pool?.end();
  });

  beforeEach(async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    if (rows.length === 0) return;
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The seed run with the clock at `instant`. */
  const seedAt = async (instant: Date): Promise<void> => {
    vi.useFakeTimers({ toFake: ["Date"], now: instant });
    await runSeed("season-now", url);
  };

  /** The season the seed writes; the test fails as an assertion when it is missing. */
  const seasonNow = async (): Promise<ProductWithOptions> => {
    const product = await repo.findProductByName(NAME);
    expect(product, `the seed left no product named ${NAME}`).not.toBeNull();
    return product as ProductWithOptions;
  };

  /** A product's option types and options as settings, every id left out. */
  const settingsOf = (product: ProductWithOptions | null) =>
    product?.optionTypes.map((type) => ({
      name: type.name,
      position: type.position,
      menuTexts: type.menuTexts ?? false,
      options: type.options.map((option) => ({ name: option.name, priceCents: option.priceCents, position: option.position })),
    }));

  /** The holder's ledger rows: the week each is for, its status and when it was paid. */
  const holderLedger = async () =>
    (
      await pool.query<{ week: string; status: string; paid_at: Date | null }>(
        `select to_char(l.pickup_date, 'YYYY-MM-DD') as week, l.status, l.paid_at
           from ledger l
           join subscriptions s on s.id = l.subscription_id
           join members m on m.id = s.member_id
          where m.email = $1
          order by l.pickup_date`,
        [HOLDER_EMAIL],
      )
    ).rows;

  /** The holder's picks: the week each set starts from and the option picked. */
  const holderPicks = async () =>
    (
      await pool.query<{ week: string; option: string }>(
        `select to_char(so.from_week, 'YYYY-MM-DD') as week, o.name as option
           from subscription_options so
           join options o on o.id = so.option_id
           join subscriptions s on s.id = so.subscription_id
           join members m on m.id = s.member_id
          where m.email = $1
          order by so.from_week`,
        [HOLDER_EMAIL],
      )
    ).rows;

  it("AC12: a run on day D, Cleveland's date, makes the prepaid season Season Now (dev), first pickup D − 21 days and last pickup D + 56 days", async () => {
    await seedAt(D_INSTANT);

    const season = await seasonNow();

    expect({ billing: season.billing, firstPickupDate: season.firstPickupDate, lastPickupDate: season.lastPickupDate }).toEqual({
      billing: "prepaid",
      firstPickupDate: addDays(D, -21),
      lastPickupDate: addDays(D, 56),
    });
  });

  it("AC12: its option type and options are the Summer 2027 season's", async () => {
    await runSeed("summer-2027", url);
    await seedAt(D_INSTANT);

    const summer = settingsOf(await repo.findProductByName(SUMMER_CSA_2027_PRODUCT_NAME));

    expect(summer?.length).toBeGreaterThan(0);
    expect(settingsOf(await seasonNow())).toEqual(summer);
  });

  it("AC12: its one holder has a paid ledger row for the season's first week and a Full share pick, and listSubscribers returns them, active", async () => {
    await seedAt(D_INSTANT);
    const season = await seasonNow();

    expect(await holderLedger()).toEqual([{ week: firstWeek(season), status: "paid", paid_at: expect.any(Date) }]);
    expect(await holderPicks()).toEqual([{ week: firstWeek(season), option: "Full share" }]);
    expect((await repo.listSubscribers(season.id)).map((row) => ({ email: row.email, status: row.status, options: row.options }))).toEqual([
      { email: HOLDER_EMAIL, status: "active", options: [{ typeName: "Share size", optionName: "Full share" }] },
    ]);
  });

  it("AC12: on day D, with no earlier-starting season loaded, currentSeason is it", async () => {
    await seedAt(D_INSTANT);
    expect((await seasonNow()).name).toBe(NAME);

    expect(currentSeason(await repo.listProducts(), D)?.name).toBe(NAME);
  });

  it("AC12: a run on D then on a later day D′ leaves the holder one paid row and one pick, both on D′'s first week, paid at D′'s noon UTC, and the season on D′'s dates", async () => {
    await seedAt(D_INSTANT);
    const before = firstWeek(await seasonNow());

    vi.setSystemTime(D2_INSTANT);
    await runSeed("season-now", url);
    const season = await seasonNow();

    expect(firstWeek(season)).not.toBe(before);
    expect({ firstPickupDate: season.firstPickupDate, lastPickupDate: season.lastPickupDate }).toEqual({
      firstPickupDate: addDays(D2, -21),
      lastPickupDate: addDays(D2, 56),
    });
    expect(await holderLedger()).toEqual([{ week: firstWeek(season), status: "paid", paid_at: new Date(`${D2}T12:00:00.000Z`) }]);
    expect(await holderPicks()).toEqual([{ week: firstWeek(season), option: "Full share" }]);
  });
});
