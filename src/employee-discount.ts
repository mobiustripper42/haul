import { isEmployee, type Member, type Role } from "./members.js";
import type { Repository, SignupConfirmation } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_DEFAULT, EMPLOYEE_DISCOUNT_PERCENT_KEY, wholeNumberSetting } from "./settings.js";

/**
 * The employee discount (issue 316, DEC-069): a percent off every Supper Club charge, worked out at each charge and each
 * display from the mark and the setting as they stand then, and stored nowhere on the subscription. Every charge and every
 * screen takes its price from here; none does its own arithmetic. The enrol step's SQL (`enrolWeek`) is the one other copy
 * of `discountedCents`' rule, held to this one by the repository contract.
 */

/** The price less the percent of it, the discount rounded down to a whole cent. */
export function discountedCents(cents: number, percent: number): number {
  return cents - Math.floor((cents * percent) / 100);
}

/** The setting's percent. A percent of 100 or more is the default, as a malformed row is, with the log line (`wholeNumberSetting`). */
export async function employeeDiscountPercent(repo: Repository): Promise<number> {
  return wholeNumberSetting(repo, EMPLOYEE_DISCOUNT_PERCENT_KEY, EMPLOYEE_DISCOUNT_PERCENT_DEFAULT, 100);
}

/** The percent this member pays less: the setting for an employee, 0 for anyone else. */
export async function memberDiscountPercent(repo: Repository, member: { employee?: boolean; role: Role }): Promise<number> {
  return isEmployee(member) ? employeeDiscountPercent(repo) : 0;
}

/** The product with each option's price discounted, for the pickers. The full-price product still prices the signup and the switch. */
export function discountedProduct(product: ProductWithOptions, percent: number): ProductWithOptions {
  return {
    ...product,
    optionTypes: product.optionTypes.map((type) => ({
      ...type,
      options: type.options.map((option) => ({ ...option, priceCents: discountedCents(option.priceCents, percent) })),
    })),
  };
}

/** The confirmation with its weekly amount discounted. The first charge is what was charged, so it is kept. */
export function withMemberPrice<T extends { weeklyCents: number }>(confirmation: T, percent: number): T {
  return { ...confirmation, weeklyCents: discountedCents(confirmation.weeklyCents, percent) };
}

/** `findSignupConfirmation` at the member's own price; null stays null. */
export async function memberSignupConfirmation(repo: Repository, member: Member, productId: string): Promise<SignupConfirmation | null> {
  const confirmation = await repo.findSignupConfirmation(member.id, productId);
  return confirmation && withMemberPrice(confirmation, await memberDiscountPercent(repo, member));
}
