import { clevelandDate } from "@core/pickup-week.js";
import type { SignupConfirmation } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { currentSeason, seasonPickupDays } from "@core/season.js";
import { getRepository } from "../services";

/** The season's pickup days, as `seasonPickupDays` gives them: the first and last, and the last day of the first week. */
type PickupDays = NonNullable<ReturnType<typeof seasonPickupDays>>;

/** A member's paid share in the current season, and its pickup days: what `loadShare` gives. */
export type Share = { season: ProductWithOptions; confirmation: SignupConfirmation; days: PickupDays };

/** `currentSeason` over the repository's products at today in Cleveland: what `/csa` and `/csa/continue` show. */
export async function findSeason(): Promise<ProductWithOptions | null> {
  return currentSeason(await getRepository().listProducts(), clevelandDate(new Date()));
}

/** The member's paid share in the current season, and the season's first and last pickup days; null when any is missing. */
export async function loadShare(memberId: string): Promise<Share | null> {
  const season = await findSeason();
  if (!season) return null;
  const confirmation = await getRepository().findSignupConfirmation(memberId, season.id);
  const days = seasonPickupDays(season);
  if (!confirmation || !days) return null;
  return { season, confirmation, days };
}
