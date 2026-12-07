import { clevelandDate, firstPickup, pickupWeek, type PickupWeek } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import type { PendingSignup, Repository } from "@core/ports/repository.js";

/** The picks of the member's pending signup for `product`, as choices (option type id to option id); null when there is none. */
export async function picksOf(repo: Repository, memberId: string, product: ProductWithOptions): Promise<Record<string, string> | null> {
  const row = await repo.findPendingSignup(memberId, product.id);
  if (!row) return null;
  return Object.fromEntries(
    product.optionTypes.flatMap((type) => {
      const picked = type.options.find((option) => row.optionIds.includes(option.id));
      return picked ? [[type.id, picked.id]] : [];
    }),
  );
}

/** The names of the options a pending row holds, in the product's order. */
export function boxOf(product: ProductWithOptions, row: PendingSignup): string {
  return product.optionTypes
    .flatMap((type) => type.options.filter((option) => row.optionIds.includes(option.id)).map((option) => option.name))
    .join(" · ");
}

/**
 * The pickup week a payment is for: the first week still open, or, over a charge that is out (`out`), the row's own week,
 * though its cutoff has passed, by the days it has now (a moved week is named by its moved days).
 */
export async function pickupWeekOf(repo: Repository, product: ProductWithOptions, out: PendingSignup | null): Promise<PickupWeek> {
  if (out) {
    const changed = (await repo.listChangedWeeks(product.id, out.pickupDate)).find((week) => week.weekOf === out.pickupDate) ?? null;
    return pickupWeek(product, out.pickupDate, changed);
  }
  const now = new Date();
  return firstPickup(product, now, await repo.listChangedWeeks(product.id, clevelandDate(now)));
}
