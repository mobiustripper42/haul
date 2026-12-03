import { clevelandDate } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { currentSeason } from "@core/season.js";
import { getRepository } from "../services";

/** `currentSeason` over the repository's products at today in Cleveland: what `/csa` and `/csa/continue` show. */
export async function findSeason(): Promise<ProductWithOptions | null> {
  return currentSeason(await getRepository().listProducts(), clevelandDate(new Date()));
}
