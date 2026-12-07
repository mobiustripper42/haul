"use server";

// Pay on /csa (issue 286): the share's one charge for the season, through the shared signup. Each landing is a path fixed in
// paths.ts, never a form value; the share's confirmation email goes after the response (issue 287).
import { redirect } from "next/navigation";
import { resolveChoices } from "@core/choices.js";
import { siteLink } from "@core/email-templates.js";
import { clevelandDate, firstPickup } from "@core/pickup-week.js";
import type { Repository } from "@core/ports/repository.js";
import { priceOfChoices, type ProductWithOptions } from "@core/products.js";
import { signUp, type SignupResult } from "@core/signup.js";
import { deliverShareConfirmation } from "@core/signup-email.js";
import { getLanguage, getTranslator } from "../language";
import { ACCOUNT_PATH } from "../paths";
import { getEmail, getPayments, getRepository, getSiteUrl } from "../services";
import { getSignedInMember } from "../session";
import { sendAfterResponse, textField } from "../sign-in/shared";
import { PAY_ERROR_SOLD_OUT } from "../supper-club/paths";
import { BUY_ANCHOR, CSA_ALREADY_FROM_PAY_PATH, CSA_DONE_PATH, CSA_PATH } from "./paths";
import { shareWording, sizeNameOf } from "./payment-wording";
import { findSeason } from "./season";

/**
 * Back to the page, with why when there is a reason, and the size kept so the member can enter their card again where they
 * were. Every landing ends in the buy card's anchor, so a notice is on screen on a phone and not 2,400px down the page.
 */
const backToPage = (
  payError: "consent" | "declined" | "unknown" | "error" | typeof PAY_ERROR_SOLD_OUT | null,
  choices: Record<string, string>,
): string => {
  const query = new URLSearchParams(payError === null ? {} : { payError });
  for (const [typeId, optionId] of Object.entries(choices)) query.set(typeId, optionId);
  return `${CSA_PATH}?${query}${BUY_ANCHOR}`;
};

/**
 * Where each outcome of a signup lands. A season not on sale lands on the page with no error, which shows the card from
 * `onSale`; an `unknown` outcome is its own error, as the charge is held and the member's next try pays the same row.
 */
function landing(result: SignupResult, choices: Record<string, string>): string {
  switch (result.outcome) {
    case "paid":
      return CSA_DONE_PATH;
    case "already_subscribed":
      return CSA_ALREADY_FROM_PAY_PATH;
    case "sold_out":
      return backToPage(PAY_ERROR_SOLD_OUT, choices);
    case "not_open":
    case "closed":
      return backToPage(null, choices);
    case "declined":
      return backToPage("declined", choices);
    case "error":
      return backToPage("error", choices);
    case "unknown":
      return backToPage("unknown", choices);
  }
}

/**
 * The share's confirmation email, after the response, and only for the request that flipped the row to confirmed
 * (`confirmedNow`), so no path can send it twice. Every read runs in the store step and the site address in the send step,
 * so a failure is logged and never reaches a share that is already paid. Mirrors the Supper Club's.
 */
function sendShareConfirmationAfterResponse(repo: Repository, memberId: string, season: ProductWithOptions, result: SignupResult): void {
  if (result.outcome !== "paid" || !result.confirmedNow) return;
  sendAfterResponse(
    memberId,
    async () => {
      const member = await repo.findMemberById(memberId);
      if (!member) throw new Error("The member is gone");
      const confirmation = await repo.findSignupConfirmation(memberId, season.id);
      if (!confirmation) throw new Error("The share has no confirmation");
      return { member, confirmation };
    },
    async ({ member, confirmation }) => {
      const siteUrl = getSiteUrl();
      await deliverShareConfirmation(getEmail(), member, confirmation, season, siteLink(siteUrl, ACCOUNT_PATH), siteUrl);
    },
    "share email not delivered",
  );
}

/**
 * Pay for a share. A visitor goes back to the page, and an unticked box back to it with the size kept; otherwise the season,
 * the price, the first pickup and the consent wording are all worked out here, from the option ids and the clock. Nothing of the
 * sort is read from the form but the pick, the card token and the tick.
 */
export async function buyShare(formData: FormData): Promise<void> {
  const member = await getSignedInMember();
  const season = await findSeason();
  if (!member || !season) redirect(CSA_PATH);

  const repo = getRepository();
  const choices = resolveChoices(
    season,
    Object.fromEntries(season.optionTypes.map((type) => [type.id, textField(formData, type.id)])),
  );
  if (formData.get("consent") === null) redirect(backToPage("consent", choices));

  const now = new Date();
  const wording = shareWording(await getTranslator(), {
    priceCents: priceOfChoices(season, choices),
    sizeName: sizeNameOf(season, choices),
    firstPickup: firstPickup(season, now, await repo.listChangedWeeks(season.id, clevelandDate(now))),
    language: await getLanguage(),
  });
  const result = await signUp(
    { repo, payments: getPayments(), now, clock: () => new Date() },
    { productId: season.id, memberId: member.id, choices, sourceId: textField(formData, "sourceId"), consentText: wording.consentText },
  );
  sendShareConfirmationAfterResponse(repo, member.id, season, result);
  redirect(landing(result, choices));
}
