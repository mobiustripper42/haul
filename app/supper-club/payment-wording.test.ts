// Issue 63, AC4–AC6: the words paymentWording makes for the checkbox and for subscriptions.consent_text.
// That the page draws them is page.test.ts, and what the links do in a browser is e2e/supper-club.spec.ts.
// The Spanish catalog is replaced for this file by the two link words alone, so the links show they come from
// the translator it is handed, and the rest of the sentence falls back to English.
import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate } from "@core/pickup-week.js";
import { paymentWording } from "./payment-wording";

vi.mock("@core/messages/es.js", () => ({
  es: { "supperClub.consentTerms": "«terms»", "supperClub.consentPrivacy": "«privacy»" },
}));

const PRICE = formatUsdWhole(8550);

const wording = (language: "en" | "es" = "en") =>
  paymentWording(createTranslator(language), { priceCents: 8550, discountPercent: 0, firstPickup: "2027-01-03", language });

// Ruling 9 (issue 211): paymentWording composes text, so its sentence and consent text are asserted whole,
// built from the catalog: a rewording passes, a dropped, swapped or wrongly filled piece fails.
const t = createTranslator("en");
const SENTENCE = t("supperClub.consent", { price: PRICE, terms: t("supperClub.consentTerms"), privacy: t("supperClub.consentPrivacy") });
const PICKUP_LINE = t("supperClub.pickupLine", { date: formatPickupDate("2027-01-03", "en"), price: PRICE });

describe("AC4 — the checkbox sentence", () => {
  it("AC4: it reads, in full, with the price in it", () => {
    expect(wording().sentence).toBe(SENTENCE);
  });
});

describe("AC5 — what subscriptions.consent_text stores", () => {
  it("AC5: it stores the two price lines, the pickup line and the sentence, joined by spaces", () => {
    expect(wording().consentText).toBe(
      [`${t("supperClub.todayLabel")}: ${PRICE}.`, `${t("supperClub.weeklyLabel")}: ${PRICE}.`, PICKUP_LINE, SENTENCE].join(" "),
    );
  });
});

describe("AC6 — the sentence in pieces", () => {
  it("AC6: sentenceParts reads as the sentence, with Terms and Privacy Policy as links to their pages", () => {
    const { sentence, sentenceParts } = wording();
    expect(sentenceParts.map((part) => (typeof part === "string" ? part : part.text)).join("")).toBe(sentence);
    expect(sentenceParts.flatMap((part) => (typeof part === "string" ? [] : [part.href]))).toEqual(["/terms", "/privacy"]);
  });

  it("AC6: the links' words come from the catalog of the language it is handed", () => {
    expect(wording("es").sentenceParts).toEqual(
      expect.arrayContaining([
        { href: "/terms", text: "«terms»" },
        { href: "/privacy", text: "«privacy»" },
      ]),
    );
  });
});

// Issue 316: the discount row, for an employee. Whether the row is there is a choice, so it is read by its catalog lines;
// the consent text is composed here, so it is asserted whole. `priceCents` is the price to charge, already discounted.
describe("AC9, AC14 (issue 316) — an employee's wording", () => {
  const DISCOUNTED = formatUsdWhole(7695);
  const employee = () => paymentWording(t, { priceCents: 7695, discountPercent: 10, firstPickup: "2027-01-03", language: "en" });
  const LABEL = t("supperClub.discountLabel");
  const VALUE = t("supperClub.discountValue", { percent: 10 });

  it("AC9: priceCents is the price it is given, the one the card form charges", () => {
    expect(employee().priceCents).toBe(7695);
  });

  it("AC14: with a percent, the discount row is its label and its value carrying the percent", () => {
    expect(employee().discountRow).toEqual({ label: LABEL, value: VALUE });
  });

  it("AC14: the consent text opens with the discount row, then the two price lines, the pickup line and the sentence", () => {
    const pickupLine = t("supperClub.pickupLine", { date: formatPickupDate("2027-01-03", "en"), price: DISCOUNTED });
    const sentence = t("supperClub.consent", { price: DISCOUNTED, terms: t("supperClub.consentTerms"), privacy: t("supperClub.consentPrivacy") });
    expect(employee().consentText).toBe(
      [`${LABEL}: ${VALUE}.`, `${t("supperClub.todayLabel")}: ${DISCOUNTED}.`, `${t("supperClub.weeklyLabel")}: ${DISCOUNTED}.`, pickupLine, sentence].join(" "),
    );
  });

  it("AC14: with a percent of 0 there is no discount row", () => {
    expect(wording().discountRow).toBeNull();
  });
});
