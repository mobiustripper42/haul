// Test-only: issue 289's share, as the header's and the account pages' tests arrange it on an InMemoryRepository: a season
// current from before it goes on sale to its end, and a member's paid share of it. Nothing that ships imports this.
import type { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Member } from "@core/members.js";
import { firstWeek } from "@core/pickup-week.js";
import type { SignupConfirmation } from "@core/ports/repository.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";

/**
 * The season, picked up on Tuesdays: its first week is May 30's, picked up Tuesday, June 1, 2027; its last pickup day is
 * Tuesday, October 26 (`seasonPickupDays`), and `findSeason` finds it on every day up to October 31.
 */
export const SEASON: ProductInput = {
  name: "Harvest Share",
  cap: 300,
  billing: "prepaid",
  firstPickupDate: "2027-06-01",
  lastPickupDate: "2027-10-31",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  pickupFirstOffset: 2,
  pickupLastOffset: 2,
  optionTypes: [
    {
      name: "Share size",
      position: 1,
      options: [
        { name: "Full share", priceCents: 79500, position: 1 },
        { name: "Half share", priceCents: 39500, position: 2 },
      ],
    },
  ],
};

/** When the share was paid: noon in Cleveland on Friday, November 20, 2026, a day no other line on an account page names. */
export const SHARE_PAID_AT = new Date("2026-11-20T17:00:00.000Z");

/** The member's Full share of `season`, for its first week, paid at SHARE_PAID_AT; its confirmation as the repository reads it. */
export async function buyShare(repo: InMemoryRepository, member: Member, season: ProductWithOptions): Promise<SignupConfirmation> {
  const option = season.optionTypes[0]?.options.find((candidate) => candidate.name === "Full share");
  const rows = await repo.savePendingSignup({
    memberId: member.id,
    productId: season.id,
    choices: Object.fromEntries(season.optionTypes.map((type) => [type.id, option?.id ?? "no such option"])),
    firstChargeCents: option?.priceCents ?? 0,
    weeklyCents: option?.priceCents ?? 0,
    pickupDate: firstWeek(season),
    consentText: "I agree to one charge for the season.",
    consentAt: new Date(SHARE_PAID_AT.getTime() - 60_000),
  });
  await repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, SHARE_PAID_AT);
  const confirmation = await repo.findSignupConfirmation(member.id, season.id);
  if (!confirmation) throw new Error("the share was not confirmed");
  return confirmation;
}
