import { addDays, firstPickup, firstWeek, pickupWeek, ordinaryOffsets, type ChangedWeek } from "./pickup-week.js";
import { hasEnded, isPrepaid, salesState, type ProductWithOptions } from "./products.js";

/**
 * The season `/csa` shows (issue 285; DEC-064): the prepaid product, found by `billing` and never by name, whose last pickup
 * date is on or after `today` (`YYYY-MM-DD`, Cleveland's date). Of several the earliest `firstPickupDate` is shown; null when
 * none has not ended.
 */
export function currentSeason(products: ProductWithOptions[], today: string): ProductWithOptions | null {
  const running = products.filter((product) => isPrepaid(product) && product.lastPickupDate != null && product.lastPickupDate >= today);
  running.sort((a, b) => a.firstPickupDate.localeCompare(b.firstPickupDate));
  return running[0] ?? null;
}

/**
 * The season's pickup days from its row (DEC-065): the first and last pickup days of its first week, and the last pickup day of
 * the latest week whose last pickup day is on or before `lastPickupDate`. Null with no `lastPickupDate`.
 */
export function seasonPickupDays(product: ProductWithOptions): { first: string; firstWeekLast: string; last: string } | null {
  const sunday = seasonLastWeek(product);
  if (sunday === null) return null;
  const opening = pickupWeek(product, firstWeek(product), null);
  return { first: opening.firstDay, firstWeekLast: opening.lastDay, last: pickupWeek(product, sunday, null).lastDay };
}

/**
 * The Sunday of the season's last week (issue 286): the latest week whose last pickup day is on or before `lastPickupDate`, so
 * the Sunday on or before `lastPickupDate` less the product's last offset. Null with no `lastPickupDate`. The one home of that
 * arithmetic, read by `seasonPickupDays` and `onSale`.
 */
export function seasonLastWeek(product: ProductWithOptions): string | null {
  const lastDate = product.lastPickupDate;
  if (lastDate == null) return null;
  const target = addDays(lastDate, -ordinaryOffsets(product).last);
  return addDays(target, -new Date(`${target}T00:00:00Z`).getUTCDay());
}

/**
 * Whether the product is on sale at `now` (issue 286; DEC-064): its sales window (`salesState`), and then `closed` when the
 * first pickup a buyer would get falls after the season's last week. A product with no last pickup date is never closed by the guard.
 */
export function onSale(product: ProductWithOptions, now: Date, changed: ChangedWeek[]): "not_open" | "open" | "closed" {
  const state = salesState(product, now);
  if (state !== "open") return state;
  const last = seasonLastWeek(product);
  return last !== null && firstPickup(product, now, changed).weekOf > last ? "closed" : "open";
}

/** A row of the admin's product list, with its badge (issue 291). */
export type ListedProduct = { product: ProductWithOptions; badge: "onSale" | "ended" | null };

/**
 * The admin's product list (issue 291): the products that have not ended, ordered by `firstPickupDate` then name, and the ended
 * ones (Past), latest `lastPickupDate` first. `today` is Cleveland's date. A current product on sale at `now` has the `onSale`
 * badge, read against its own changed weeks; an ended one has `ended`.
 */
export function productList(
  products: ProductWithOptions[],
  today: string,
  now: Date,
  changedBy: Map<string, ChangedWeek[]>,
): { current: ListedProduct[]; past: ListedProduct[] } {
  const ended = (product: ProductWithOptions) => hasEnded(product, today);
  const current = products
    .filter((product) => !ended(product))
    .sort((a, b) => a.firstPickupDate.localeCompare(b.firstPickupDate) || a.name.localeCompare(b.name))
    .map((product): ListedProduct => ({ product, badge: onSale(product, now, changedBy.get(product.id) ?? []) === "open" ? "onSale" : null }));
  const past = products
    .filter(ended)
    .sort((a, b) => (b.lastPickupDate ?? "").localeCompare(a.lastPickupDate ?? ""))
    .map((product): ListedProduct => ({ product, badge: "ended" }));
  return { current, past };
}
