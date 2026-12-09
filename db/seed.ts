/**
 * Dev seeds: named, re-runnable data for by-hand checks. `npm run db:seed:<name>` loads one into
 * haul_dev (or the URL given). Production's configuration is edited with SQL (DEC-007); the
 * exceptions are the first writes of `supper-club`, `summer-2027` and `menu-library` with `--production` (issues 60, 284,
 * 323), below.
 *
 * The rules every seed keeps; `db/seed.test.ts` runs every seed in `SEEDS` against them:
 * - Alone (AC3): a seed that needs another seed's rows makes them itself.
 * - Twice (AC4): a second run leaves every table's contents exactly as after the first, so a seed
 *   never stamps the current time or a fresh random value on a row it already made.
 * - Stacked (AC5): any order of seeds gives the same result.
 * - Only its own rows (AC6): a seed puts back the columns it names on the rows it names, and
 *   touches nothing else. Upsert, never delete-and-reinsert: an `id` survives a re-run.
 * - Local only (AC9): `runSeed` refuses a URL whose host is not the dev box, before connecting;
 *   the exceptions are `supper-club`, `summer-2027` and `menu-library` with `production` (issues 60, 284, 323).
 * - Rows only: schema changes go through migrations (DEC-013).
 *
 * Adding a seed: a file `db/seeds/<name>.ts` exporting `seed`, a key in `SEEDS`, and a
 * `db:seed:<name>` script in package.json. The test fails naming any of the three that is missing.
 */
import { fileURLToPath } from "node:url";
import { createClient, LOCAL_HOSTS, OVERRIDE_HOST_PARAMS } from "../src/adapters/pg-connect.js";
import type { Client } from "../src/adapters/pg-connect.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../src/products.js";
import { DEFAULT_DATABASE_URL } from "./migrate.js";
import { loadMenuLibrary } from "./menu-library.js";
import { seed as accountWeeks } from "./seeds/account-weeks.js";
import { seed as details } from "./seeds/details.js";
import { seed as fall2026 } from "./seeds/fall-2026.js";
import { seed as members } from "./seeds/members.js";
import { seed as membersList } from "./seeds/members-list.js";
import { seed as menus } from "./seeds/menus.js";
import { seed as pickupWeeks } from "./seeds/pickup-weeks.js";
import { seed as seasonNow } from "./seeds/season-now.js";
import { seed as subscribers } from "./seeds/subscribers.js";
import { seed as summer2027, SUMMER_CSA_2027_PRODUCT_NAME } from "./seeds/summer-2027.js";
import { seed as summer2027ShareHolder } from "./seeds/summer-2027-share-holder.js";
import { seed as supperClub } from "./seeds/supper-club.js";
import { seed as weekLists } from "./seeds/week-lists.js";

export type Seed = (db: Client) => Promise<void>;

export const SEEDS: Readonly<Record<string, Seed>> = {
  "account-weeks": accountWeeks,
  details,
  "fall-2026": fall2026,
  members,
  "members-list": membersList,
  menus,
  "pickup-weeks": pickupWeeks,
  "season-now": seasonNow,
  subscribers,
  "summer-2027": summer2027,
  "summer-2027-share-holder": summer2027ShareHolder,
  "supper-club": supperClub,
  "week-lists": weekLists,
};

/**
 * Throws unless `url` points at the local dev box. Seeds and resets are dev only. "Local" is the
 * connection layer's own rule (`LOCAL_HOSTS`, `OVERRIDE_HOST_PARAMS`), so the two cannot drift.
 */
export function assertLocalUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // The URL is not echoed: it can carry a password.
    throw new Error("Refusing to run: the database URL does not parse, so its host cannot be checked.");
  }
  for (const param of OVERRIDE_HOST_PARAMS) {
    if (parsed.searchParams.has(param)) {
      throw new Error(`Refusing to run: the database URL carries a "${param}" parameter, which replaces its host.`);
    }
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Refusing to run: host "${parsed.hostname}" is not local. Dev seeds and resets run only against localhost, 127.0.0.1 or [::1].`,
    );
  }
}

/**
 * The seeds `production` may run, each with what must not be there yet, so it writes once: `supper-club` writes
 * production's Supper Club configuration (issue 60) and `summer-2027` its season (issue 284), each refused when a product
 * of its name is already there, so each writes once, per product; `menu-library` writes Lenny's ten menus on no week
 * (issue 323), refused unless `menus` is empty. `menu-library` is not in `SEEDS`: it is not an npm script, and a dev run
 * refuses it as an unknown name.
 */
const PRODUCTION_SEEDS: Readonly<Record<string, { run: Seed; absent: { product: string } | { empty: "menus" } }>> = {
  "supper-club": { run: supperClub, absent: { product: SUPPER_CLUB_PRODUCT_NAME } },
  "summer-2027": { run: summer2027, absent: { product: SUMMER_CSA_2027_PRODUCT_NAME } },
  "menu-library": {
    run: async (db) => {
      await loadMenuLibrary(db);
    },
    absent: { empty: "menus" },
  },
};

/**
 * Runs the seed called `name` against the database at `url`, in one transaction.
 *
 * `production` skips the local-host guard for the seeds in `PRODUCTION_SEEDS` alone, and refuses when what the seed
 * writes is already there, so it writes once; after that it is edited with SQL (DEC-007). Any other name gets the
 * production refusal.
 */
export async function runSeed(
  name: string,
  url: string = DEFAULT_DATABASE_URL,
  { production = false }: { production?: boolean } = {},
): Promise<void> {
  const allowed = production && Object.hasOwn(PRODUCTION_SEEDS, name) ? PRODUCTION_SEEDS[name] : undefined;
  if (production && !allowed) {
    throw new Error(`Refusing to run: --production runs only ${Object.keys(PRODUCTION_SEEDS).join(", ")}.`);
  }
  const run = allowed?.run ?? (Object.hasOwn(SEEDS, name) ? SEEDS[name] : undefined);
  if (!run) {
    throw new Error(`No seed named "${name}". Seeds: ${Object.keys(SEEDS).join(", ")}.`);
  }
  if (!production) assertLocalUrl(url);
  const db = createClient(url);
  await db.connect();
  try {
    await db.query("begin");
    try {
      if (allowed && "product" in allowed.absent) {
        const product = allowed.absent.product;
        if ((await db.query("select 1 from products where name = $1", [product])).rows.length > 0) {
          throw new Error(`Refusing to run: the product "${product}" is already there. It is written once; edit it with SQL.`);
        }
      }
      if (allowed && "empty" in allowed.absent && (await db.query(`select 1 from ${allowed.absent.empty} limit 1`)).rows.length > 0) {
        throw new Error(`Refusing to run: ${allowed.absent.empty} is not empty. Production's ${name} is written once; edit it with SQL.`);
      }
      await run(db);
      await db.query("commit");
    } catch (e) {
      // A rollback that fails too (the connection died) must not replace the seed's error.
      await db.query("rollback").catch(() => undefined);
      throw e;
    }
  } finally {
    await db.end();
  }
}

// CLI: `tsx db/seed.ts <name> [url] [--production]`. Deliberately not DATABASE_URL, for the reason at db/migrate.ts:54-55.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const production = args.includes("--production");
  const [name, url] = args.filter((a) => a !== "--production");
  if (!name) {
    console.error(
      `Usage: tsx db/seed.ts <name> [url] [--production]. Seeds: ${Object.keys(SEEDS).join(", ")}. With --production: ${Object.keys(PRODUCTION_SEEDS).join(", ")}.`,
    );
    process.exit(1);
  }
  if (production && !url) {
    console.error("--production needs the database URL: it never defaults to haul_dev.");
    process.exit(1);
  }
  runSeed(name, url ?? DEFAULT_DATABASE_URL, { production })
    .then(() => console.log(`Seeded: ${name}.`))
    .catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
