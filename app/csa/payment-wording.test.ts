// Issue 286, AC1, AC4 and AC13: the words shareWording makes for the share's price panel, checkbox, button and
// subscriptions.consent_text. That /csa hands them to the payment step is app/csa/page.test.ts's, and that the action stores
// them app/csa/actions.test.ts's. shareWording composes text, so its output is asserted whole, built from the catalog: a
// rewording passes, a dropped, swapped or wrongly filled piece fails (as app/supper-club/payment-wording.test.ts does).
import { describe, expect, it } from "vitest";
import { createTranslator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate, type PickupWeek } from "@core/pickup-week.js";
import { shareWording } from "./payment-wording";

const t = createTranslator("en");
const PRICE = formatUsdWhole(79500);

/** The share's first pickup: the week of May 30 2027, picked up on its Tuesday, June 1. */
const FIRST: PickupWeek = { weekOf: "2027-05-30", firstDay: "2027-06-01", lastDay: "2027-06-01", moved: false };

const wording = (firstPickup: PickupWeek = FIRST) => shareWording(t, { priceCents: 79500, sizeName: "Full share", firstPickup, language: "en" });

const SENTENCE = t("csa.pay.consent", { price: PRICE, size: "Full share", terms: t("supperClub.consentTerms"), privacy: t("supperClub.consentPrivacy") });
const PICKUP_LINE = t("csa.pay.pickupLine", { date: formatPickupDate("2027-06-01", "en") });

describe("AC1 — the payment step's words", () => {
  it("AC1: the price is the size's whole-dollar price; the button, the sentence and the pickup line are filled with it, the size and the first pickup day", () => {
    expect(wording()).toMatchObject({
      price: PRICE,
      pickupLine: PICKUP_LINE,
      sentence: SENTENCE,
      button: t("csa.pay.button", { price: PRICE }),
    });
  });

  it("AC1: sentenceParts reads as the sentence, with Terms and Privacy Policy as links to their pages", () => {
    const { sentence, sentenceParts } = wording();
    expect(sentenceParts.map((part) => (typeof part === "string" ? part : part.text)).join("")).toBe(sentence);
    expect(sentenceParts.flatMap((part) => (typeof part === "string" ? [] : [part.href]))).toEqual(["/terms", "/privacy"]);
  });
});

describe("AC4 — what subscriptions.consent_text stores", () => {
  it("AC4: the price row, the price note and the consent sentence, joined as shown", () => {
    expect(wording().consentText).toBe([`${t("csa.pay.todayLabel")}: ${PRICE}.`, PICKUP_LINE, SENTENCE].join(" "));
  });
});

describe("AC13 — the first pickup is the week's own first day", () => {
  it("AC13: a first week moved to Monday May 31 gives the note Monday's date, not the ordinary Tuesday's", () => {
    const moved: PickupWeek = { weekOf: "2027-05-30", firstDay: "2027-05-31", lastDay: "2027-05-31", moved: true };
    const { pickupLine } = wording(moved);
    expect(pickupLine).toBe(t("csa.pay.pickupLine", { date: formatPickupDate("2027-05-31", "en") }));
    expect(pickupLine).toContain(formatPickupDate("2027-05-31", "en"));
  });
});
