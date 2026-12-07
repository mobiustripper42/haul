import type { Language, Translator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate, type PickupWeek } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { consentParts, PRIVACY_MARK, TERMS_MARK, type PaymentWording } from "../supper-club/payment-wording";

/**
 * The share's words for the price panel, the checkbox, the button and `consent_text` (issue 286): one "today, for the whole
 * season" row, the first-pickup note and the one-time consent sentence, so the text shown and the text stored cannot differ.
 * The page calls it for each size; the action calls it for the size paid for, and stores the result.
 */
export function shareWording(
  t: Translator,
  input: { priceCents: number; sizeName: string; firstPickup: PickupWeek; language: Language },
): PaymentWording {
  const price = formatUsdWhole(input.priceCents);
  const size = input.sizeName;
  const pickupLine = t("csa.pay.pickupLine", { date: formatPickupDate(input.firstPickup.firstDay, input.language) });
  const terms = t("supperClub.consentTerms");
  const privacy = t("supperClub.consentPrivacy");
  const sentence = t("csa.pay.consent", { price, size, terms, privacy });
  return {
    price,
    pickupLine,
    sentence,
    sentenceParts: consentParts(t("csa.pay.consent", { price, size, terms: TERMS_MARK, privacy: PRIVACY_MARK }), terms, privacy),
    button: t("csa.pay.button", { price }),
    consentText: [`${t("csa.pay.todayLabel")}: ${price}.`, pickupLine, sentence].join(" "),
  };
}

/**
 * The name of the size priced at `priceCents`: the option of the season's size type (its first) with that price. The page
 * words each price a pick can come to and the action the price it charges, both through this, so the words shown are the words stored.
 */
export function sizeNameAt(season: ProductWithOptions, priceCents: number): string {
  return season.optionTypes[0]?.options.find((option) => option.priceCents === priceCents)?.name ?? "";
}
