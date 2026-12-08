// Test-only: issue 292's share holders, as the season's member pages' tests arrange them on an InMemoryRepository: a person's
// share of a season, paid, pending or cancelled. Nothing that ships imports this.
import type { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { firstWeek } from "@core/pickup-week.js";
import type { PendingSignup } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { SHARE_PAID_AT } from "../account/share-fixture";
import type { Person } from "./subscribers-fixture";

/** What a share was bought with: its size (an option of the season's first type), the amount charged, and when it was paid. */
export type ShareTerms = { size?: string; chargeCents?: number; paidAt?: Date };

/** The person's pending signup for a share of `season`, for its first week; the amount is the size's price unless given. */
export async function pendingShare(
  repo: InMemoryRepository,
  season: ProductWithOptions,
  person: Person,
  { size = "Full share", chargeCents }: ShareTerms = {},
): Promise<PendingSignup> {
  const member = await repo.saveAccount({
    email: person.email,
    firstName: person.firstName ?? "",
    lastName: person.lastName ?? "",
    phone: person.phone ?? "",
    language: "en",
  });
  const option = season.optionTypes[0]?.options.find((candidate) => candidate.name === size);
  const cents = chargeCents ?? option?.priceCents ?? 0;
  return repo.savePendingSignup({
    memberId: member.id,
    productId: season.id,
    choices: Object.fromEntries(season.optionTypes.map((type) => [type.id, type.options.find((candidate) => candidate.name === size)?.id ?? "no such option"])),
    firstChargeCents: cents,
    weeklyCents: cents,
    pickupDate: firstWeek(season),
    consentText: "I agree to one charge for the season.",
    consentAt: new Date(SHARE_PAID_AT.getTime() - 60_000),
  });
}

/** The person's paid share of `season`: an active subscription, so a share holder. Its subscription and member ids. */
export async function holdShare(
  repo: InMemoryRepository,
  season: ProductWithOptions,
  person: Person,
  terms: ShareTerms = {},
): Promise<{ subscriptionId: string; memberId: string }> {
  const signup = await pendingShare(repo, season, person, terms);
  await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, terms.paidAt ?? SHARE_PAID_AT);
  const member = await repo.findMemberByEmail(person.email);
  return { subscriptionId: signup.subscriptionId, memberId: member?.id ?? "no member" };
}

/** The person's share of `season`, paid and then cancelled (a refund done by hand, retired with SQL). Its subscription id. */
export async function cancelledShare(repo: InMemoryRepository, season: ProductWithOptions, person: Person, terms: ShareTerms = {}): Promise<string> {
  const { subscriptionId } = await holdShare(repo, season, person, terms);
  await repo.cancelSubscription(subscriptionId, new Date((terms.paidAt ?? SHARE_PAID_AT).getTime() + 24 * 60 * 60_000));
  return subscriptionId;
}
