import { memberDiscountPercent, withMemberPrice } from "@core/employee-discount.js";
import type { Member } from "@core/members.js";
import type { MemberSubscription } from "@core/ports/repository.js";
import { requireSupperClub, type ProductWithOptions } from "@core/products.js";
import type { Share } from "../csa/season";
import { getRepository } from "../services";
import { requireMember } from "../session";

/**
 * A signed-in member's account (issue 260): the member, the Supper Club, and their newest subscription or null for a member who never joined.
 * Issue 316: `confirmation.weeklyCents` is what the member is charged each week, the percent off for an employee; `discountPercent` is that
 * percent, 0 for none, for the switch form's prices.
 */
export type Account = { member: Member; product: ProductWithOptions; confirmation: MemberSubscription | null; discountPercent: number };

/** An account holding a subscription, active or cancelled: what the weeks' loaders and `declinedNotice` read. They never read the percent. */
export type Subscribed = Omit<Account, "discountPercent"> & { confirmation: MemberSubscription };

/**
 * The gate the account pages share (issue 155, issue 260): the signed-in member, the Supper Club, and their newest subscription,
 * active or cancelled (issue 139), so a paid week still to come stays in reach after a cancel and a rejoin shows the new
 * one, or null for a member who never joined. Signed out → `/sign-in`; it never sends a member elsewhere for lacking a
 * subscription, so each caller handles `confirmation: null` (DEC-055).
 */
export async function requireAccount(): Promise<Account> {
  const member = await requireMember();
  const repo = getRepository();
  const product = await requireSupperClub(repo);
  const stored = await repo.findMemberSubscription(member.id, product.id);
  const discountPercent = await memberDiscountPercent(repo, member);
  return { member, product, confirmation: stored && withMemberPrice(stored, discountPercent), discountPercent };
}

/** A share-only member: a paid share in the current season and no Supper Club subscription at all, cancelled ones included. */
export function isShareOnly(confirmation: MemberSubscription | null, share: Share | null): boolean {
  return share !== null && confirmation === null;
}

/** Issue 290: a member holding both products: a Supper Club subscription, active or cancelled, and a paid share in the current season. */
export function holdsBoth(confirmation: MemberSubscription | null, share: Share | null): boolean {
  return confirmation !== null && share !== null;
}
