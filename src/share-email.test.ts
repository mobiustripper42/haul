// Issue 287: deliverShareConfirmation, the email a member gets for a paid share, over the real catalogs. Which keys it reads,
// and the whole body in order, is src/share-email-catalog.test.ts's; who sends it, and when, is app/csa/actions.test.ts's and
// src/charge-run.test.ts's. Here: the send, and the values the email carries.
import { describe, expect, it } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import type { Member } from "./members.js";
import { formatUsdWhole } from "./money.js";
import { formatPickupDate, monthDay, weekdayName } from "./pickup-week.js";
import type { SignupConfirmation } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";
import { seasonPickupDays } from "./season.js";
import { deliverShareConfirmation } from "./signup-email.js";

const ACCOUNT_URL = "https://members.example.test/account";
const SITE_URL = "https://members.example.test";

/** The season, picked up on Tuesdays: its first week is May 30's, picked up June 1; its last pickup is October 26. */
const season: ProductWithOptions = new InMemoryRepository().addProduct({
  name: "Summer CSA 2027",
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
});
const LAST_DAY = seasonPickupDays(season)?.last ?? "no last pickup day";

const member = (over: Partial<Member> = {}): Member => ({
  id: "6f1c2a52-8f7e-4c3b-9d0a-1b2c3d4e5f60",
  email: "ada@example.com",
  language: "en",
  role: "member",
  createdAt: new Date("2026-10-01T12:00:00.000Z"),
  firstName: "Ada",
  lastName: "Lovelace",
  phone: "216-555-0100",
  emailConfirmedAt: new Date("2026-10-01T12:00:00.000Z"),
  squareCustomerId: null,
  menuEmails: true,
  ...over,
});

/** A Full share paid on December 3 for the season's first week, picked up Tuesday June 1. */
const confirmation = (over: Partial<SignupConfirmation> = {}): SignupConfirmation => ({
  subscriptionId: "5eed0000-0000-4000-8000-000000000001",
  pickupDate: "2027-05-30",
  firstDay: "2027-06-01",
  lastDay: "2027-06-01",
  moved: false,
  firstChargeCents: 79500,
  weeklyCents: 79500,
  chargedDate: "2026-12-03",
  options: [{ typeName: "Share size", optionName: "Full share" }],
  optionsFromWeek: "2027-05-30",
  choices: { size: "full" },
  ...over,
});

/** Of `parts`, those found in `text` one after another, each after the end of the last: equal to `parts` when all are there in that order. */
function inSequence(text: string, parts: readonly string[]): string[] {
  const found: string[] = [];
  let from = 0;
  for (const part of parts) {
    const index = text.indexOf(part, from);
    if (index < 0) break;
    found.push(part);
    from = index + part.length;
  }
  return found;
}

/** The one message sent for these. */
async function sent(subject: Member = member(), details: SignupConfirmation = confirmation(), accountUrl = ACCOUNT_URL, siteUrl = SITE_URL) {
  const email = new FakeEmail();
  await deliverShareConfirmation(email, subject, details, season, accountUrl, siteUrl);
  expect(email.sent).toHaveLength(1);
  return email.sent[0] ?? { to: "", subject: "", text: "" };
}

describe("AC1 — the send", () => {
  it("AC1: one message goes to the member's address, and the port's receipt comes back", async () => {
    const email = new FakeEmail();
    const receipt = await deliverShareConfirmation(email, member(), confirmation(), season, ACCOUNT_URL, SITE_URL);
    expect(email.sent.map((message) => message.to)).toEqual(["ada@example.com"]);
    expect(receipt.id).toBe("fake-0");
  });
});

// Issue 385 stage 2: main's email port (issue 341) names each message's member and template, for its email_sent row; the
// share confirmation, built by hand as the Supper Club's is, names itself shareConfirmation.
describe("issue 385 — the confirmation names its member and template", () => {
  it("AC1 (issue 385): the message carries the member's id and shareConfirmation", async () => {
    const email = new FakeEmail();
    await deliverShareConfirmation(email, member({ id: "0a7e5c1d-2b3f-4e5a-8c9d-0e1f2a3b4c5d" }), confirmation(), season, ACCOUNT_URL, SITE_URL);
    expect(email.sent.map(({ memberId, template }) => ({ memberId, template }))).toEqual([
      { memberId: "0a7e5c1d-2b3f-4e5a-8c9d-0e1f2a3b4c5d", template: "shareConfirmation" },
    ]);
  });
});

describe("AC2 — what was bought, what was charged, and when and where to collect it", () => {
  it("AC2: the body carries, in order, the option line, the charge date and amount, the first pickup, the pickup weekday twice, the season's first and last dates, the account link and the legal links", async () => {
    const { text } = await sent();
    const day = weekdayName("2027-06-01", "en");
    const values = [
      "Share size: Full share",
      formatPickupDate("2026-12-03", "en"),
      formatUsdWhole(79500),
      formatPickupDate("2027-06-01", "en"),
      day,
      day,
      monthDay("2027-06-01", "en"),
      monthDay(LAST_DAY, "en"),
      ACCOUNT_URL,
      `${SITE_URL}/terms`,
      `${SITE_URL}/privacy`,
    ];
    expect(inSequence(text, values)).toEqual(values);
  });

  it("AC2: the amount is the confirmation's charge, whole, not the size's price", async () => {
    const { text } = await sent(member(), confirmation({ firstChargeCents: 70000 }));
    expect(text).toContain(formatUsdWhole(70000));
    expect(text).not.toContain(formatUsdWhole(79500));
    expect(text).not.toContain("$700.00");
  });

  it("AC2: a share bought after the first week's cutoff names its own week's day as the first pickup and the next steps' first date, not the season's first", async () => {
    const later = confirmation({ pickupDate: "2027-06-13", firstDay: "2027-06-15", lastDay: "2027-06-15", optionsFromWeek: "2027-06-13" });
    const { text } = await sent(member(), later);
    const values = [formatPickupDate("2027-06-15", "en"), monthDay("2027-06-15", "en"), monthDay(LAST_DAY, "en")];
    expect(inSequence(text, values)).toEqual(values);
  });

  it("AC2: one line per option, as many as there are, the stored names as they are", async () => {
    const options = [
      { typeName: "Share size", optionName: "Half share" },
      { typeName: "Add eggs", optionName: "A dozen" },
    ];
    expect((await sent(member(), confirmation({ options }))).text).toContain("\nShare size: Half share\nAdd eggs: A dozen\n");
  });

  it("AC2: the account line carries the whole link it is given, and the legal links come from the site address", async () => {
    const { text } = await sent(member(), confirmation(), "https://elsewhere.example.test/account", "https://other.example.test");
    expect(text).toContain("https://elsewhere.example.test/account");
    expect(text).toContain("https://other.example.test/terms");
    expect(text).toContain("https://other.example.test/privacy");
    expect(text).not.toContain("https://elsewhere.example.test/terms");
  });
});

describe("AC3 — the member's saved language", () => {
  it("AC3: a member whose saved language is es gets the dates and the weekday in Spanish", async () => {
    const { text } = await sent(member({ language: "es" }));
    const day = weekdayName("2027-06-01", "es");
    const values = [
      formatPickupDate("2026-12-03", "es"),
      formatPickupDate("2027-06-01", "es"),
      day,
      day,
      monthDay("2027-06-01", "es"),
      monthDay(LAST_DAY, "es"),
    ];
    expect(inSequence(text, values)).toEqual(values);
  });
});
