import type { ChangedWeek } from "./pickup-week.js";
import type { Repository } from "./ports/repository.js";
import { onSale } from "./season.js";

export const SUPPER_CLUB_PRODUCT_NAME = "Supper Club";

export type ProductOption = { id: string; name: string; priceCents: number; position: number };

/** `menuTexts` marks the type whose options each get a menu text (issue 140), at most one per product; absent reads as false. */
export type ProductOptionType = { id: string; name: string; position: number; menuTexts?: boolean; options: ProductOption[] };

/** How a product is charged: each week, or once up front (issue 282). */
export type Billing = "weekly" | "prepaid";

export type ProductWithOptions = {
  id: string;
  name: string;
  cap: number;
  firstPickupDate: string;
  cutoffWeekday: number;
  cutoffTime: string;
  /** Issue 282: absent reads as weekly. */
  billing?: Billing;
  /** Issue 282: `YYYY-MM-DD`; absent reads as null. */
  lastPickupDate?: string | null;
  /** Issue 282: absent reads as null. */
  salesOpen?: Date | null;
  /** Issue 282: absent reads as null. */
  salesClose?: Date | null;
  /** Issue 283: the first pickup day, in days from the week's Sunday; absent reads as 0. */
  pickupFirstOffset?: number;
  /** Issue 283: the last pickup day, in days from the week's Sunday; absent reads as 1. */
  pickupLastOffset?: number;
  optionTypes: ProductOptionType[];
};

/** `ProductWithOptions` with every `id` left out: the product's, its option types' and their options'. */
export type ProductInput = Omit<ProductWithOptions, "id" | "optionTypes"> & {
  optionTypes: Array<Omit<ProductOptionType, "id" | "options"> & { options: Array<Omit<ProductOption, "id">> }>;
};

/**
 * The sum of the picked options' prices, in cents (docs/SPEC.md §7.1). `choices` maps an option type id to
 * an option id; a type with no pick, or a pick that is not its option, adds nothing.
 */
export function priceOfChoices(product: ProductWithOptions, choices: Record<string, string>): number {
  let total = 0;
  for (const type of product.optionTypes) {
    total += type.options.find((option) => option.id === choices[type.id])?.priceCents ?? 0;
  }
  return total;
}

/** The type's cheapest option, the first by position among equals; undefined for a type with no options. */
function cheapestOption(type: ProductOptionType): ProductOption | undefined {
  return [...type.options].sort((a, b) => a.priceCents - b.priceCents || a.position - b.position)[0];
}

/**
 * The cheapest option of each type as choices (the menu page's join panel price, through `priceOfChoices`), and the name
 * of the cheapest option of the first type, by position, that is not the menu type: the size. Null with no such type.
 */
export function cheapestChoices(product: ProductWithOptions): { choices: Record<string, string>; sizeName: string | null } {
  const choices: Record<string, string> = {};
  for (const type of product.optionTypes) {
    const option = cheapestOption(type);
    if (option) choices[type.id] = option.id;
  }
  const sizeType = [...product.optionTypes].sort((a, b) => a.position - b.position).find((type) => type.menuTexts !== true);
  return { choices, sizeName: (sizeType && cheapestOption(sizeType)?.name) ?? null };
}

/** The one comparison of held spots with the cap: a cap lowered below the count still reads as sold out. */
export function isSoldOut(product: { cap: number }, held: number): boolean {
  return held >= product.cap;
}

/**
 * Whether a product is on sale at `now` (issue 282): `not_open` before `salesOpen`, `closed` from `salesClose` on, `open`
 * otherwise. The window is half-open, so `now` equal to `salesOpen` is open; a bound that is null or absent never limits.
 */
export function salesState(product: Pick<ProductWithOptions, "salesOpen" | "salesClose">, now: Date): "not_open" | "open" | "closed" {
  if (product.salesOpen && now.getTime() < product.salesOpen.getTime()) return "not_open";
  if (product.salesClose && now.getTime() >= product.salesClose.getTime()) return "closed";
  return "open";
}

/** Every price the picks can come to: the sum of one option from each type. */
export function pricesOf(product: ProductWithOptions): number[] {
  let sums = new Set([0]);
  for (const type of product.optionTypes) {
    sums = new Set([...sums].flatMap((sum) => type.options.map((option) => sum + option.priceCents)));
  }
  return [...sums];
}

/** Whether the product is charged once up front (issue 282; DEC-064): the one test of the charge type, absent reading as weekly. */
export function isPrepaid(product: Pick<ProductWithOptions, "billing">): boolean {
  return product.billing === "prepaid";
}

/** The product's option type marked `menuTexts`, the one a menu has a text for each option of (issue 243). */
export function menuTextsType(product: ProductWithOptions): ProductOptionType | undefined {
  return product.optionTypes.find((candidate) => candidate.menuTexts === true);
}

/** An admin section a product can have, in the header's order (issue 291). */
export type AdminSection = "members" | "menus" | "weeks" | "lists";

/**
 * The admin sections the product has, in the header's order (issue 291): Members always, Menus when one of its option types has
 * menu texts, Weeks and Weekly lists when it is not prepaid. The header's links and the pages' 404 guard both read it.
 */
export function adminSections(product: ProductWithOptions): AdminSection[] {
  const sections: AdminSection[] = ["members"];
  if (menuTextsType(product)) sections.push("menus");
  if (!isPrepaid(product)) sections.push("weeks", "lists");
  return sections;
}

/** A row of the admin's product list, with its badge (issue 291). */
export type ListedProduct = { product: ProductWithOptions; badge: "onSale" | "ended" | null };

/** Whether the product's last pickup day is before `today`, Cleveland's date (issue 291): the product list's Past. */
export function hasEnded(product: ProductWithOptions, today: string): boolean {
  return product.lastPickupDate != null && product.lastPickupDate < today;
}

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

/** The Supper Club product. It is seeded data, so a database without it is broken, not empty. */
export async function requireSupperClub(repo: Repository): Promise<ProductWithOptions> {
  const product = await repo.findProductByName(SUPPER_CLUB_PRODUCT_NAME);
  if (!product) throw new Error(`The product "${SUPPER_CLUB_PRODUCT_NAME}" is not in the database`);
  return product;
}
