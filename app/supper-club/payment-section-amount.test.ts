// Issue 316, AC9: the amount PaymentSection hands the card form. `CardEntry` keeps its amount in a ref, so its own
// markup cannot show it; here it is replaced by a stand-in that writes the `amountCents` it is given into the markup.
// Everything else the section shows is ./payment-section.test.ts's.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "@core/i18n.js";
import { attributesOf } from "../screen-test-helpers";
import { paymentWording } from "./payment-wording";
import { PaymentSection, type PaymentText } from "./payment-section";

vi.mock("./actions", () => ({ joinSupperClub: async () => {} }));
vi.mock("../../components/ui/card-entry", () => ({
  CardEntry: ({ amountCents }: { amountCents: number }) => createElement("output", { "data-amount": String(amountCents) }),
}));

const t = createTranslator("en");

const TEXT: PaymentText = {
  legend: "",
  cardLabel: "",
  cardHint: "",
  testCard: "",
  cardFailed: "",
  cardRefused: "",
  cardLoading: "",
  todayLabel: "",
  weeklyLabel: "",
  consentError: "",
  declined: "",
  error: "",
  capHint: "",
};

const PRICES = [
  { typeId: "size", options: [{ id: "two", priceCents: 5000 }, { id: "four", priceCents: 8000 }] },
  { typeId: "menu", options: [{ id: "standard", priceCents: 0 }, { id: "vegan", priceCents: 0 }] },
];

/** The words for each full-price sum, built from the price to charge for it, as the page hands them over. */
const wordingsAt = (percent: number) => {
  const charged = percent === 0 ? { "5000": 5000, "8000": 8000 } : { "5000": 4500, "8000": 7200 };
  return Object.fromEntries(
    Object.entries(charged).map(([sum, priceCents]) => [sum, paymentWording(t, { priceCents, discountPercent: percent, firstPickup: "2027-01-03", language: "en" })]),
  );
};

/** The amount the card form was handed, for the picks given. */
const amountFor = (percent: number): string | undefined =>
  attributesOf(
    renderToStaticMarkup(
      createElement(PaymentSection, {
        prices: PRICES,
        choices: { size: "four", menu: "standard" },
        wordings: wordingsAt(percent),
        payError: undefined,
        text: TEXT,
        card: { testMode: false, applicationId: undefined, locationId: undefined, billing: { email: "ada@example.com" } },
      }),
    ),
    "output",
  )[0]?.["data-amount"];

describe("AC9 (issue 316) — the amount handed to the card form", () => {
  it("AC9: for an employee it is the wording's price, the picks' sum less the percent: 7200", () => {
    expect(amountFor(10)).toBe("7200");
  });

  it("AC9: for a member with no discount it is the picks' sum: 8000", () => {
    expect(amountFor(0)).toBe("8000");
  });
});
