import { historyRows, lastPickup, lockedWeek, upcomingRows, type HistoryRow, type UpcomingRow } from "@core/account-weeks.js";
import { memberMenuLines } from "@core/menus.js";
import { firstWeek, nextPickup, pastWeeks, upcomingWeeks, weeksFrom, type AdminWeek, type ChangedWeek } from "@core/pickup-week.js";
import type { MemberWeeks } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { getRepository } from "../../services";
import type { Subscribed } from "../subscriber";

/** The product's changed weeks and the subscription's ledger: the paired read every loader here starts from. */
async function readWeeks(product: ProductWithOptions, subscriptionId: string): Promise<[ChangedWeek[], MemberWeeks]> {
  const repo = getRepository();
  return Promise.all([repo.listChangedWeeks(product.id, firstWeek(product)), repo.listMemberWeeks(subscriptionId)]);
}

/**
 * The member's Upcoming rows at `now` (issue 137): the one home the Upcoming weeks page and its Skip and Unskip
 * actions load them through, so they cannot disagree about which weeks exist or which button each has. A cancelled
 * subscription (issue 139) keeps only its paid weeks, with no button. A locked one (issue 198) passes `lockedWeek`, the
 * one place the lock is read: no button, and the weeks after the declined week read Locked.
 */
export async function loadUpcomingRows({ product, confirmation }: Subscribed, now: Date): Promise<UpcomingRow[]> {
  const [changed, ledger] = await readWeeks(product, confirmation.subscriptionId);
  return upcomingRows(upcomingWeeks(product, now, changed, confirmation.pickupDate), ledger, product, confirmation.status === "cancelled", lockedWeek(confirmation));
}

/**
 * Issue 202: the member's next week at `now`, walked from the product's weeks with their skips, `declinedWeek` as
 * `lockedOn`; with `cutoffAhead`, the first whose cutoff is still ahead. The one read account home and Update your card share.
 */
export async function loadNextPickup({ product, confirmation }: Subscribed, now: Date, options: { cutoffAhead?: boolean } = {}): Promise<AdminWeek | null> {
  const [changed, ledger] = await readWeeks(product, confirmation.subscriptionId);
  return nextPickup(weeksFrom(product, now, changed), confirmation.pickupDate, confirmation.declinedWeek, { ...options, skipped: ledger.skipped });
}

/** The History rows for the weeks that have passed at `now`, newest first (issue 155): the ledger decides which weeks they list. */
function historyOf(product: ProductWithOptions, now: Date, changed: ChangedWeek[], ledger: MemberWeeks, firstWeek: string): HistoryRow[] {
  return historyRows(pastWeeks(product, now, changed, firstWeek), ledger, firstWeek);
}

/**
 * The member's History rows at `now` (issue 155), and the ledger they were read from, whose paid rows hold the picks each
 * paid week was charged for. `firstWeek` is the signup's.
 */
export async function loadHistoryRows(product: ProductWithOptions, subscriptionId: string, firstWeek: string, now: Date): Promise<{ rows: HistoryRow[]; ledger: MemberWeeks }> {
  const [changed, ledger] = await readWeeks(product, subscriptionId);
  return { rows: historyOf(product, now, changed, ledger, firstWeek), ledger };
}

/** Issue 290: each Upcoming row's picks, keyed by its `week.weekOf`, as `loadRowPicks` reads them. */
export type RowPicks = Map<string, { typeName: string; optionName: string }[]>;

/**
 * Issue 290: the picks in effect for each Upcoming row, keyed by its `week.weekOf`: its paid row's picks in `ledger`, else
 * those for its `picksWeek` (DEC-033). The one read `loadWeekMenus` and the product line share.
 */
export async function loadRowPicks({ confirmation }: Subscribed, rows: UpcomingRow[], ledger: MemberWeeks): Promise<RowPicks> {
  const paidPicks = new Map(ledger.paid.map((row) => [row.weekOf, row.options]));
  const unpaid = new Set(rows.filter((row) => !paidPicks.has(row.week.weekOf)).map((row) => row.picksWeek));
  const picked = await getRepository().findOptionsForWeeks(confirmation.subscriptionId, [...unpaid]);
  return new Map(rows.map((row) => [row.week.weekOf, paidPicks.get(row.week.weekOf) ?? picked.get(row.picksWeek) ?? []]));
}

/** A listed week's menu as its rolldown draws it (issue 243): the menu's name, whether its email has yet to go out, and the member's own dishes. */
export type WeekMenu = { name: string; proposed: boolean; dishes: string[] };

/**
 * The menus of the Upcoming `rows` that have a rolldown (issue 243): an open week with a menu that has dishes for the member's
 * choice, keyed by its week. Each week shows the picks in effect for it, `picks` from `loadRowPicks` (a paid week's own, which
 * already count a spent week credit; any other's, those for the week its row says its meal comes from).
 */
export async function loadWeekMenus({ product }: Subscribed, rows: UpcomingRow[], picks: RowPicks): Promise<Map<string, WeekMenu>> {
  const open = rows.filter((row) => row.week.closedAt === null);
  const menus = await getRepository().findWeekMenus(product.id, open.map((row) => row.week.weekOf));
  const found = new Map<string, WeekMenu>();
  for (const row of open) {
    const assigned = menus.get(row.week.weekOf);
    if (assigned === undefined) continue;
    const dishes = memberMenuLines(product, assigned.menu, picks.get(row.week.weekOf) ?? []);
    if (dishes.length > 0) found.set(row.week.weekOf, { name: assigned.menu.name, proposed: assigned.sentAt === null, dishes });
  }
  return found;
}

/**
 * The subscription's last pickup at `now` (issue 139), the one load account home, `/account/cancel` and the admin
 * confirm share. Paid rows sit on or after the subscription's first week, so the load needs no first week: it reads
 * Upcoming weeks and History from the product's calendar.
 */
export async function loadLastPickup(product: ProductWithOptions, subscriptionId: string, now: Date): Promise<ReturnType<typeof lastPickup>> {
  const [changed, ledger] = await readWeeks(product, subscriptionId);
  const upcoming = upcomingRows(upcomingWeeks(product, now, changed), ledger, product);
  return lastPickup(upcoming, historyOf(product, now, changed, ledger, firstWeek(product)));
}
