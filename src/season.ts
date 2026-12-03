import { addDays, firstWeek, pickupWeek, ordinaryOffsets } from "./pickup-week.js";
import { isPrepaid, type ProductWithOptions } from "./products.js";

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
  const lastDate = product.lastPickupDate;
  if (lastDate == null) return null;
  const opening = pickupWeek(product, firstWeek(product), null);
  // The latest Sunday whose last pickup day is on or before `lastDate`: the Sunday on or before `lastDate` less the offset.
  const target = addDays(lastDate, -ordinaryOffsets(product).last);
  const sunday = addDays(target, -new Date(`${target}T00:00:00Z`).getUTCDay());
  return { first: opening.firstDay, firstWeekLast: opening.lastDay, last: pickupWeek(product, sunday, null).lastDay };
}
