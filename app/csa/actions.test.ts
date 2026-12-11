// Issue 286: buyShare, the pay action on /csa, over a FakePayments and an InMemoryRepository, as
// app/supper-club/actions.test.ts holds joinSupperClub: `next/headers` is faked, `redirect` throws as the real one does,
// and `after` collects its callback for the test to run. What signUp does with a product, its sales check and its cap is
// src/signup.test.ts's; this holds the door: what the action hands signUp, where each outcome lands, and what a paid share
// leaves behind (the row, the card, the consent, the order line, a Supper Club subscription untouched). Issue 287: the share's
// confirmation email, sent after the response only by the request that confirmed the row; its words and values are
// src/share-email.test.ts's.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "@core/adapters/fake-email.js";
import { FakePayments } from "@core/adapters/fake-payments.js";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { siteLink } from "@core/email-templates.js";
import { createTranslator } from "@core/i18n.js";
import { chargeLine } from "@core/ledger-charge.js";
import type { Member } from "@core/members.js";
import { firstPickup } from "@core/pickup-week.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { PaymentsError } from "@core/ports/payments.js";
import { signSession } from "@core/sign-in/session.js";
import { deliverShareConfirmation } from "@core/signup-email.js";
import { signUp } from "@core/signup.js";
import { emptyRequest } from "../next-headers-fake";
import { ACCOUNT_PATH } from "../paths";
import { redirectOf } from "../screen-test-helpers";
import { SUPPER_CLUB_FROM_PAY } from "../supper-club/paths";
import { shareWording } from "./payment-wording";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  email: undefined as unknown as import("@core/adapters/fake-email.js").FakeEmail,
  payments: undefined as unknown as import("@core/adapters/fake-payments.js").FakePayments,
  secret: "test-session-secret-that-is-long-enough-0123456789",
  siteUrl: "https://members.example.test",
}));
const scheduled = vi.hoisted(() => ({ tasks: [] as unknown[] }));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({
  after: (task: unknown) => {
    scheduled.tasks.push(task);
  },
}));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => services.email,
  getPayments: () => services.payments,
  getSessionSecret: () => services.secret,
  getSiteUrl: () => services.siteUrl,
  isProduction: () => process.env.NODE_ENV === "production",
}));

// 2026-12-03 in Cleveland: before the season's first pickup, the week of May 30 2027, picked up Tuesday June 1.
const T0 = new Date("2026-12-03T17:00:00.000Z");
const ADA = "ada@example.com";
const SOURCE = "cnon:card-nonce-ok";
const OTHER_SOURCE = "cnon:another-card";
const FULL = 79500;

const SUPPER_CLUB: ProductInput = {
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [
    { name: "How many people?", position: 1, options: [{ name: "2 people", priceCents: 5000, position: 1 }] },
    { name: "Which menu?", position: 2, options: [{ name: "Standard", priceCents: 0, position: 1 }] },
  ],
};

const seasonInput = (over: Partial<ProductInput> = {}): ProductInput => ({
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
        { name: "Full share", priceCents: FULL, position: 1 },
        { name: "Half share", priceCents: 39500, position: 2 },
      ],
    },
  ],
  ...over,
});

let repo: InMemoryRepository;
let club: ProductWithOptions;
let season: ProductWithOptions;
let member: Member;

/** A fresh repository holding the Supper Club and the season, with `over` on the season's row, and Ada, confirmed. */
const stock = async (over: Partial<ProductInput> = {}) => {
  repo = new InMemoryRepository();
  services.repo = repo;
  club = repo.addProduct(SUPPER_CLUB);
  season = repo.addProduct(seasonInput(over));
  member = await repo.saveAccount({ email: ADA, firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
  await repo.confirmMemberEmail(member.id, T0);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: T0 });
  request.current = emptyRequest();
  scheduled.tasks = [];
  services.email = new FakeEmail();
  services.payments = new FakePayments();
  await stock();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const load = () => import("./actions");

const signIn = () => {
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
};

// An id the product lacks reads as a string that matches nothing, so a test fails on what it asserts.
const sizeType = () => season.optionTypes[0]?.id ?? "no such option type";
const fullShare = () => season.optionTypes[0]?.options[0]?.id ?? "no such option";

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};

/** Pay for a Full share, with the box ticked. */
const pay = (over: Record<string, string> = {}) => form({ [sizeType()]: fullShare(), sourceId: SOURCE, consent: "on", ...over });

const unticked = () => {
  const fields = pay();
  fields.delete("consent");
  return fields;
};

const buy = async (fields: FormData) => redirectOf((await load()).buyShare(fields));

/** The redirect's path and each query value, whatever order they come in. */
const landed = (to: string) => {
  const url = new URL(to, "https://members.example.test");
  return { path: url.pathname, query: Object.fromEntries(url.searchParams) };
};

const sizeKept = () => ({ [sizeType()]: fullShare() });

const activeShare = () => repo.findActiveSubscription(member.id, season.id);

async function runScheduled(): Promise<void> {
  for (const task of scheduled.tasks.splice(0)) await (typeof task === "function" ? task() : task);
}

/** Nothing was asked of Square: no customer, no charge. */
const expectNothingAtSquare = () => {
  expect(services.payments.customers).toEqual([]);
  expect(services.payments.charges).toEqual([]);
};

describe("AC2 — one charge for the whole season", () => {
  it("AC2: a paid share lands on /csa/done, after one payment for the size's price", async () => {
    signIn();
    expect(await buy(pay())).toBe("/csa/done");
    expect(services.payments.charges.map((charge) => [charge.amountCents, charge.result.outcome])).toEqual([[FULL, "paid"]]);
  });

  it("AC2: the season's subscription is active, and its one ledger row is the first pickup week's, at the full price, paid", async () => {
    signIn();
    await buy(pay());
    const subscription = await activeShare();
    expect(subscription).not.toBeNull();
    const weeks = await repo.listMemberWeeks(subscription?.id ?? "no subscription");
    expect(weeks.paid.map(({ weekOf, amountCents }) => ({ weekOf, amountCents }))).toEqual([{ weekOf: firstPickup(season, T0, []).weekOf, amountCents: FULL }]);
    expect(weeks.declined).toEqual([]);
    expect(weeks.locked).toEqual([]);
  });
});

describe("AC3 — no tick, no charge", () => {
  it("AC3: pay without the tick goes back to /csa with payError=consent and the size kept, and nothing is written or sent to Square", async () => {
    signIn();
    expect(landed(await buy(unticked()))).toEqual({ path: "/csa", query: { payError: "consent", ...sizeKept() } });
    expectNothingAtSquare();
    expect(await repo.findPendingSignup(member.id, season.id)).toBeNull();
  });
});

describe("AC4 — the consent stored", () => {
  it("AC4: what is stored is shareWording's consent text for the size's name and price and the season's first pickup", async () => {
    signIn();
    const save = vi.spyOn(repo, "savePendingSignup");
    await buy(pay({ consentText: "FORGED" }));
    const shown = shareWording(createTranslator("en"), { priceCents: FULL, sizeName: "Full share", firstPickup: firstPickup(season, T0, []), language: "en" });
    expect(save.mock.calls.map(([input]) => input.consentText)).toEqual([shown.consentText]);
  });
});

describe("AC5 — a declined card", () => {
  it("AC5: a decline goes back to /csa with payError=declined and the size kept, and no subscription is active", async () => {
    signIn();
    services.payments.declineCard(SOURCE, "GENERIC_DECLINE");
    expect(landed(await buy(pay()))).toEqual({ path: "/csa", query: { payError: "declined", ...sizeKept() } });
    expect(await activeShare()).toBeNull();
  });

  it("AC5: paying again with a good card goes through under the same row", async () => {
    signIn();
    services.payments.declineCard(SOURCE, "GENERIC_DECLINE");
    await buy(pay());
    const declined = await repo.findPendingSignup(member.id, season.id);
    expect(declined).not.toBeNull();

    expect(await buy(pay({ sourceId: OTHER_SOURCE }))).toBe("/csa/done");
    expect((await activeShare())?.id).toBe(declined?.subscriptionId);
    expect(services.payments.charges.map((charge) => [charge.referenceId, charge.result.outcome])).toEqual([
      [declined?.ledgerId, "declined"],
      [declined?.ledgerId, "paid"],
    ]);
  });
});

describe("AC6 — the last share goes while they pay", () => {
  it("AC6: at the cap, nothing is sent to Square and they land on /csa with payError=soldout", async () => {
    await stock({ cap: 1 });
    const other = await repo.createMember({ email: "grace@example.com" });
    const held = await repo.savePendingSignup({
      memberId: other.id,
      productId: season.id,
      choices: sizeKept(),
      firstChargeCents: FULL,
      weeklyCents: FULL,
      pickupDate: "2027-05-30",
      consentText: "I agree.",
      consentAt: T0,
    });
    await repo.startSignupCharge(held.subscriptionId, T0);
    signIn();
    expect(landed(await buy(pay()))).toMatchObject({ path: "/csa", query: { payError: "soldout" } });
    expectNothingAtSquare();
  });
});

describe("AC7 — no second share", () => {
  it("AC7: pay from a stale tab by a member with an active share lands on /csa/already with the Pay mark, and nothing is charged", async () => {
    const row = await repo.savePendingSignup({
      memberId: member.id,
      productId: season.id,
      choices: sizeKept(),
      firstChargeCents: FULL,
      weeklyCents: FULL,
      pickupDate: "2027-05-30",
      consentText: "I agree.",
      consentAt: T0,
    });
    await repo.confirmSignupRows(row.ledgerId, "PAYMENT_EARLIER", row.amountCents, T0);
    signIn();
    expect(landed(await buy(pay()))).toEqual({ path: "/csa/already", query: { from: SUPPER_CLUB_FROM_PAY } });
    expect(services.payments.charges).toEqual([]);
  });
});

describe("AC8, AC9 — paying from a stale tab when the season is not on sale", () => {
  it.each([
    ["not open yet", { salesOpen: new Date("2027-03-01T14:00:00.000Z") }],
    ["closed", { salesClose: new Date("2026-12-01T14:00:00.000Z") }],
  ])("AC8, AC9: %s, pay lands on /csa with the size kept and no payError, and nothing is written or charged", async (_what, over) => {
    await stock(over);
    signIn();
    expect(landed(await buy(pay()))).toEqual({ path: "/csa", query: sizeKept() });
    expectNothingAtSquare();
    expect(await repo.findPendingSignup(member.id, season.id)).toBeNull();
  });
});

describe("AC12 — the share's Square line", () => {
  it("AC12: the payment's one line is the one chargeLine gives the season for the size and the first pickup week", async () => {
    signIn();
    await buy(pay());
    const row = { options: [{ typeName: "Share size", optionName: "Full share" }], pickupDate: firstPickup(season, T0, []).weekOf };
    expect(services.payments.charges.map((charge) => charge.line)).toEqual([chargeLine(season, row)]);
  });
});

describe("AC15 — the card is saved", () => {
  it("AC15: the card is saved once, from the payment, and the share holds it", async () => {
    signIn();
    const save = vi.spyOn(services.payments, "saveCard");
    await buy(pay());
    const [charge] = services.payments.charges;
    const paymentId = charge?.result.outcome === "paid" ? charge.result.paymentId : "no payment";
    expect(save.mock.calls.map(([input]) => input.sourceId)).toEqual([paymentId]);
    expect(await repo.findSubscriptionCard((await activeShare())?.id ?? "no subscription")).not.toBeNull();
  });
});

// Issue 287, AC1 and AC4: whether the share's confirmation goes, and to whom. Its words and values are src/share-email.test.ts's.
describe("AC1 (issue 287) — paying for a share sends one email", () => {
  it("AC1: a share this request confirms lands on /csa/done and, after the response, sends the member one email, built by deliverShareConfirmation from findSignupConfirmation", async () => {
    signIn();
    expect(await buy(pay())).toBe("/csa/done");
    await runScheduled();
    expect(services.email.sent.map((message) => message.to)).toEqual([ADA]);
    const saved = await repo.findMemberById(member.id);
    const confirmation = await repo.findSignupConfirmation(member.id, season.id);
    expect(confirmation).not.toBeNull();
    const expected = new FakeEmail();
    if (saved && confirmation) await deliverShareConfirmation(expected, saved, confirmation, season, siteLink(services.siteUrl, ACCOUNT_PATH), services.siteUrl);
    expect(services.email.sent).toEqual(expected.sent);
  });
});

describe("AC4 (issue 287) — no second email", () => {
  /** Another tab's confirm lands while this request waits on Square's reply: this request's result is paid, not confirmed by it. */
  const otherTabConfirmsDuringCharge = () => {
    const real = services.payments.charge.bind(services.payments);
    vi.spyOn(services.payments, "charge").mockImplementationOnce(async (input) => {
      const result = await real(input);
      if (result.outcome === "paid") await repo.confirmSignupRows(input.referenceId ?? "no reference", result.paymentId, input.amountCents, T0);
      return result;
    });
  };

  it("AC4: a paid share whose row another tab confirmed while it paid lands on /csa/done and sends no email, then or after the response", async () => {
    signIn();
    otherTabConfirmsDuringCharge();
    expect(await buy(pay())).toBe("/csa/done");
    await runScheduled();
    expect(services.email.sent).toEqual([]);
  });

  it.each<[string, () => unknown]>([
    ["declined", () => services.payments.declineCard(SOURCE, "GENERIC_DECLINE")],
    ["unknown", () => vi.spyOn(services.payments, "charge").mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"))],
  ])("AC4: a pay that is %s sends no email, then or after the response", async (_outcome, arrange) => {
    arrange();
    signIn();
    expect(landed(await buy(pay())).path).toBe("/csa");
    await runScheduled();
    expect(services.email.sent).toEqual([]);
  });

  it("AC4: a pay by a member whose share is already active lands on /csa/already and sends no email, then or after the response", async () => {
    const row = await repo.savePendingSignup({
      memberId: member.id,
      productId: season.id,
      choices: sizeKept(),
      firstChargeCents: FULL,
      weeklyCents: FULL,
      pickupDate: "2027-05-30",
      consentText: "I agree.",
      consentAt: T0,
    });
    await repo.confirmSignupRows(row.ledgerId, "PAYMENT_EARLIER", row.amountCents, T0);
    signIn();
    expect(landed(await buy(pay())).path).toBe("/csa/already");
    await runScheduled();
    expect(services.email.sent).toEqual([]);
  });
});

describe("AC18 — a Supper Club member buys a share", () => {
  it("AC18: the share is paid and active, and the Supper Club subscription's row, card and ledger are as they were", async () => {
    const [size, menu] = club.optionTypes;
    const choices = { [size?.id ?? "no size type"]: size?.options[0]?.id ?? "no size", [menu?.id ?? "no menu type"]: menu?.options[0]?.id ?? "no menu" };
    const joined = await signUp(
      { repo, payments: services.payments, now: T0, clock: () => T0 },
      { productId: club.id, memberId: member.id, choices, sourceId: "cnon:club-card", consentText: "I agree to a weekly charge." },
    );
    expect(joined.outcome).toBe("paid");
    const clubId = joined.subscriptionId ?? "no subscription";
    const clubState = async () => ({
      subscription: await repo.findMemberSubscription(member.id, club.id),
      card: await repo.findSubscriptionCard(clubId),
      weeks: await repo.listMemberWeeks(clubId),
    });
    const before = await clubState();

    signIn();
    expect(await buy(pay())).toBe("/csa/done");
    expect(await activeShare()).not.toBeNull();
    expect(await clubState()).toEqual(before);
  });
});

// Issue 286, AC19 and AC20: a pay with no answer, and where every refused pay lands. Square's answer lost on the way back.
const noAnswer = () => new DOMException("The operation timed out.", "TimeoutError");

describe("AC19 — a pay whose answer was lost", () => {
  it("AC19: a charge with no answer lands on /csa with payError=unknown and the size kept", async () => {
    signIn();
    vi.spyOn(services.payments, "charge").mockRejectedValue(noAnswer());
    expect(landed(await buy(pay()))).toEqual({ path: "/csa", query: { payError: "unknown", ...sizeKept() } });
  });
});

describe("AC20 — a refused pay lands on the buy card", () => {
  /** Another member's share with its charge out: the one spot at a cap of 1 is held. */
  const holdTheLastShare = async () => {
    await stock({ cap: 1 });
    const other = await repo.createMember({ email: "grace@example.com" });
    const held = await repo.savePendingSignup({
      memberId: other.id,
      productId: season.id,
      choices: sizeKept(),
      firstChargeCents: FULL,
      weeklyCents: FULL,
      pickupDate: "2027-05-30",
      consentText: "I agree.",
      consentAt: T0,
    });
    await repo.startSignupCharge(held.subscriptionId, T0);
  };
  const outage = () => new PaymentsError({ status: 503, category: "API_ERROR", code: "SERVICE_UNAVAILABLE", detail: "Try later." });

  it.each<[string, () => unknown, () => FormData]>([
    ["consent", () => undefined, unticked],
    ["declined", () => services.payments.declineCard(SOURCE, "GENERIC_DECLINE"), pay],
    ["unknown", () => vi.spyOn(services.payments, "charge").mockRejectedValue(noAnswer()), pay],
    ["error", () => vi.spyOn(services.payments, "findCustomersByEmail").mockRejectedValueOnce(outage()), pay],
    ["soldout", holdTheLastShare, pay],
  ])("AC20: a pay refused with payError=%s lands on /csa, ending in #buy", async (payError, arrange, fields) => {
    await arrange();
    signIn();
    const to = await buy(fields());
    expect(landed(to)).toMatchObject({ path: "/csa", query: { payError } });
    expect(new URL(to, services.siteUrl).hash).toBe("#buy");
  });
});

// Issue 296, AC6: only the charge run tells the admins about a charge it can't confirm; a share's unknown is left to the
// run's next firing, which looks it up. What the run sends is src/charge-run.test.ts's.
describe("AC6 (issue 296) — a share purchase that ends unknown tells no admin", () => {
  it("AC6: with an admin on file, a pay with no answer records charge_outcome_unknown, emails no admin and records no charge_unknown_told", async () => {
    const lenny = await repo.createMember({ email: "lenny@example.com", role: "admin" });
    signIn();
    vi.spyOn(services.payments, "charge").mockRejectedValue(noAnswer());
    await buy(pay());
    await runScheduled();
    expect(repo.events().map((event) => event.kind)).toContain("charge_outcome_unknown");
    expect(repo.events().filter((event) => event.kind === "charge_unknown_told")).toEqual([]);
    expect(services.email.sent.filter((message) => message.to === lenny.email)).toEqual([]);
  });
});
