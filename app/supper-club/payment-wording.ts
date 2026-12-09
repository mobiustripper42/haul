import type { Language, Translator } from "@core/i18n.js";
import { PRIVACY_PATH, TERMS_PATH } from "@core/legal-documents.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate } from "@core/pickup-week.js";

/** What a price comes to in words, for the price panel, the checkbox, the button and the stored consent. */
export type PaymentWording = {
  /** The price to charge, in cents, already discounted: what the card form is given (issue 316). */
  priceCents: number;
  price: string;
  /** Issue 316: an employee's discount row for the price panel, which the consent text opens with; null without a discount. */
  discountRow: { label: string; value: string } | null;
  /** "First pickup: …. After that, your card is charged … until you cancel." */
  pickupLine: string;
  /** The checkbox's sentence, in plain words. */
  sentence: string;
  /** The same sentence in pieces: its words, and "Terms" and "Privacy Policy" as the links they are. */
  sentenceParts: (string | { href: string; text: string })[];
  /** "Join and pay $50". */
  button: string;
  /** What `subscriptions.consent_text` holds: the panel, the pickup line and the sentence, as shown. */
  consentText: string;
};

// Private-use characters, which no sentence holds, stand where a link goes while the sentence is cut.
export const TERMS_MARK = "\uE000";
export const PRIVACY_MARK = "\uE001";

/**
 * A sentence marked with `TERMS_MARK` and `PRIVACY_MARK` where each link goes, cut at the markers into its words and its two
 * links, so the pieces keep the order the language gives them. Both wordings call it (issue 286).
 */
export function consentParts(marked: string, terms: string, privacy: string): (string | { href: string; text: string })[] {
  return marked
    .split(new RegExp(`(${TERMS_MARK}|${PRIVACY_MARK})`))
    .filter((piece) => piece !== "")
    .map((piece) =>
      piece === TERMS_MARK
        ? { href: TERMS_PATH, text: terms }
        : piece === PRIVACY_MARK
          ? { href: PRIVACY_PATH, text: privacy }
          : piece,
    );
}

/**
 * The one home for the words the price panel, the checkbox, the button and `consent_text` share, so the
 * text shown and the text stored cannot differ. The page calls it for each price a pick can come to; the
 * action calls it for the price it charges, and stores the result (docs/SPEC.md §7.12). `priceCents` is the price to
 * charge, already discounted (`discountedCents`); `discountPercent` is the percent that was taken off, 0 for none, and
 * only names the discount row.
 */
export function paymentWording(
  t: Translator,
  input: { priceCents: number; discountPercent: number; firstPickup: string; language: Language },
): PaymentWording {
  const price = formatUsdWhole(input.priceCents);
  const pickupLine = t("supperClub.pickupLine", { date: formatPickupDate(input.firstPickup, input.language), price });
  const terms = t("supperClub.consentTerms");
  const privacy = t("supperClub.consentPrivacy");
  const sentence = t("supperClub.consent", { price, terms, privacy });
  // The same sentence with a marker where each link goes.
  const sentenceParts = consentParts(t("supperClub.consent", { price, terms: TERMS_MARK, privacy: PRIVACY_MARK }), terms, privacy);
  const discountRow =
    input.discountPercent > 0
      ? { label: t("supperClub.discountLabel"), value: t("supperClub.discountValue", { percent: input.discountPercent }) }
      : null;
  return {
    priceCents: input.priceCents,
    price,
    discountRow,
    pickupLine,
    sentence,
    sentenceParts,
    button: t("supperClub.joinAndPay", { price }),
    consentText: [
      ...(discountRow ? [`${discountRow.label}: ${discountRow.value}.`] : []),
      `${t("supperClub.todayLabel")}: ${price}.`,
      `${t("supperClub.weeklyLabel")}: ${price}.`,
      pickupLine,
      sentence,
    ].join(" "),
  };
}
