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
    priceCents: input.priceCents,
    price,
    discountRow: null,
    pickupLine,
    sentence,
    sentenceParts: consentParts(t("csa.pay.consent", { price, size, terms: TERMS_MARK, privacy: PRIVACY_MARK }), terms, privacy),
    button: t("csa.pay.button", { price }),
    consentText: [`${t("csa.pay.todayLabel")}: ${price}.`, pickupLine, sentence].join(" "),
  };
}

/**
 * The name of the size picked: the option of the season's size type (its first) that `choices` names. A pick that is not an
 * option of it is a bug, not a blank in the consent text, so it throws. The page and the action both word the size through
 * this, so the words shown are the words stored.
 */
export function sizeNameOf(season: ProductWithOptions, choices: Record<string, string>): string {
  const type = season.optionTypes[0];
  const name = type?.options.find((option) => option.id === choices[type.id])?.name;
  if (name === undefined) throw new Error(`The season "${season.name}" has no size option picked in ${JSON.stringify(choices)}`);
  return name;
}
