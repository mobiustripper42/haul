/**
 * The `season-now` seed (issue 292): a season running on the day it runs, with one share holder, so the season's member
 * pages can be checked by hand on any day. Cleveland's date is taken from `clevelandDate(new Date())`.
 *
 * It copies the `summer-2027` seed's settings, its option type and its options, and takes only the name and the two dates
 * of its own: the first pickup 21 days before the run day and the last 56 days after it. Its one holder has a `paid`
 * ledger row for the season's first week and a Full share pick, paid at the run day's noon UTC. A run on a later day
 * moves the dates and clears the holder's rows for the week that was the first, so one of each stands; a run on the same
 * day writes nothing new. Load it or the Summer 2027 seeds, not both: `currentSeason` takes the earliest-starting season.
 */
import type { Client } from "../../src/adapters/pg-connect.js";
import { addDays, clevelandDate } from "../../src/pickup-week.js";
import { PRODUCT, writeSeason } from "./summer-2027.js";
import { seedShareHolder } from "./summer-2027-share-holder.js";

const NAME = "Season Now (dev)";
const HOLDER = { email: "share.now@example.com", firstName: "Nora", lastName: "Now", phone: "(216) 555-0145", subscriptionId: "5eed2000-0000-4000-8000-000000000002" };
/** Days from the first pickup to the run day, and from the run day to the last pickup. */
const STARTED_DAYS_AGO = 21;
const ENDS_IN_DAYS = 56;

export async function seed(db: Client): Promise<void> {
  const today = clevelandDate(new Date());
  const productId = await writeSeason(db, {
    ...PRODUCT,
    name: NAME,
    firstPickupDate: addDays(today, -STARTED_DAYS_AGO),
    lastPickupDate: addDays(today, ENDS_IN_DAYS),
  });
  await seedShareHolder(db, productId, { ...HOLDER, paidAt: `${today}T12:00:00Z` });
}
