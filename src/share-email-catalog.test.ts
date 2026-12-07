// Issue 287, AC3: as src/signup-email-catalog.test.ts holds the Supper Club's, the Spanish catalog is replaced for this whole
// file by a stand-in whose every value is its own key in guillemets, so a Spanish render shows exactly which keys the share
// email reads, in order, and any English it wrote itself shows up beside them: the whole body, block by block in the spec's
// Wording order, which also holds that it names no weekly charge and no weekly menu (AC2). The keys that render reads are
// then looked up in the real src/messages/es.ts, so none falls back to English. The size names are the season's rows and
// stay as stored.
import { describe, expect, it, vi } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import type { Member } from "./members.js";
import { deliverShareConfirmation } from "./signup-email.js";

vi.mock("./messages/es.js", async () => {
  const { en } = await import("./messages/en.js");
  return { es: Object.fromEntries(Object.keys(en).map((key) => [key, `«${key}»`])) };
});

const ACCOUNT_URL = "https://members.example.test/account";

const season = new InMemoryRepository().addProduct({
  name: "Summer CSA 2027",
  cap: 300,
  billing: "prepaid",
  firstPickupDate: "2027-06-01",
  lastPickupDate: "2027-10-31",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  pickupFirstOffset: 2,
  pickupLastOffset: 2,
  optionTypes: [{ name: "Share size", position: 1, options: [{ name: "Full share", priceCents: 79500, position: 1 }] }],
});

const member = (firstName: string | null): Member => ({
  id: "6f1c2a52-8f7e-4c3b-9d0a-1b2c3d4e5f60",
  email: "ana@example.com",
  language: "es",
  role: "member",
  createdAt: new Date("2026-10-01T12:00:00.000Z"),
  firstName,
  lastName: null,
  phone: null,
  emailConfirmedAt: null,
  squareCustomerId: null,
  menuEmails: true,
});

const CONFIRMATION = {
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
};

async function sent(firstName: string | null) {
  const email = new FakeEmail();
  await deliverShareConfirmation(email, member(firstName), CONFIRMATION, season, ACCOUNT_URL, "https://members.example.test");
  expect(email.sent).toHaveLength(1);
  const message = email.sent[0] ?? { subject: "", text: "" };
  return { subject: message.subject, text: message.text };
}

/** Wording's nine blocks: within a block each line ends with a newline, and blocks are separated by a blank line. */
const body = (heading: string): string =>
  [
    heading,
    "",
    "«email.shareConfirmation.thanks»",
    "",
    "Share size: Full share",
    "«email.shareConfirmation.charged»",
    "«supperClub.box.firstPickup»",
    "",
    "«email.signupConfirmation.pickup»",
    "«csa.done.pickupWhere»",
    "«csa.done.next.pickup»",
    "«csa.donated»",
    "",
    "«csa.done.next.paid»",
    "",
    `«supperClub.done.account»: ${ACCOUNT_URL}`,
    "",
    "«email.signupConfirmation.signIn»",
    "",
    "«email.signupConfirmation.questions»",
    "",
    "«email.signOff»",
    "«brand.address»",
    "«email.shareConfirmation.footerReason»",
    "",
    "«email.legalTerms»",
    "«email.legalPrivacy»",
  ].join("\n");

describe("AC3 — the share email through the stand-in catalog", () => {
  it("AC3: every line comes from the catalog of the member's saved language, in Wording's order, the size names as stored", async () => {
    expect((await sent("Ana")).text).toBe(body("«email.shareConfirmation.heading»"));
  });

  it("AC3: the subject comes from the member's catalog", async () => {
    expect((await sent("Ana")).subject).toBe("«email.shareConfirmation.subject»");
  });

  it("AC3: with no first name the heading is the done page's title", async () => {
    expect((await sent(null)).text).toBe(body("«csa.done.title»"));
  });

  it("AC3: every key the email reads, with a first name and without, has a Spanish value in src/messages/es.ts", async () => {
    const { es } = await vi.importActual<typeof import("./messages/es.js")>("./messages/es.js");
    const spanish: Readonly<Record<string, string>> = es;
    const read = new Set<string>();
    for (const firstName of ["Ana", null]) {
      const { subject, text } = await sent(firstName);
      for (const [, key] of `${subject}\n${text}`.matchAll(/«([\w.]+)»/g)) if (key !== undefined) read.add(key);
    }
    expect([...read].filter((key) => !spanish[key])).toEqual([]);
  });
});
