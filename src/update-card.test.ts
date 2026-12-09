// Issue 145: updateCard over the three fakes, saved once and again. The settle step's rules — what a paid, a declined
// and an unanswered charge write and record, and when an unknown outcome is recorded — are owned here. What the claim
// decides (out, busy, inactive, a closed week's declined row) is the repository's (src/adapters/charge-run-contract.ts), and
// what a save over a charge that is out sends is takeCharge's (src/ledger-charge.test.ts): here one case each goes through. The page and the actions only map the
// outcome to a message. A declined row is the fake's `addLedgerRow` seam, as a charge run's decline leaves it: with the
// lock (issue 196) a subscription holds one. A provider that gives no answer is a spy on one method, which falls
// through to the fake once it is spent, as src/signup.test.ts and src/charge-run.test.ts do.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { FakePayments } from "./adapters/fake-payments.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import { runCharges } from "./charge-run.js";
import { sha256Key } from "./customer-match.js";
import { renderEmail } from "./email-templates.js";
import { createTranslator } from "./i18n.js";
import { chargeLine, orderKey } from "./ledger-charge.js";
import type { Member } from "./members.js";
import { formatUsdWhole } from "./money.js";
import { clevelandDate, formatPickupDate, pickupWeek, weekTitle, type PickupWeek } from "./pickup-week.js";
import { IdempotencyKeyReusedError, PaymentsError, type Card } from "./ports/payments.js";
import type { Actor } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_KEY } from "./settings.js";
import { updateCard, type UpdateCardResult } from "./update-card.js";

// The Supper Club's weeks: January 3 is the first. By NOW, Wednesday January 20, the cutoffs of January 17 and 24
// have passed (January 24's at the end of Monday the 18th): January 17's row was declined, and the charge run's next
// firing at NOW enrols January 24.
const FIRST = "2027-01-03";
const JAN_17 = "2027-01-17";
const JAN_24 = "2027-01-24";
const SIGNED_UP_AT = new Date("2026-12-01T15:00:00.000Z");
const NOW = new Date("2027-01-20T15:00:00.000Z");
/** The clock once a charge's answer is back: the moment `paid_at` records. */
const PAID_AT = new Date("2027-01-20T15:00:30.000Z");
/** `n` minutes after a save's charge is sent. */
const minutesOn = (n: number): Date => new Date(PAID_AT.getTime() + n * 60_000);
const CLOSED_AT = new Date("2027-01-19T15:00:00.000Z");
const SITE_URL = "https://members.example.test";
const SQUARE_TEXT = "Card declined: the reason Square gave, for member 4242";
/** The card on file before the update: not one FakePayments makes, so it is told apart from the new card by brand and last four. */
const OLD_CARD: Card = { id: "ccof:old-card", brand: "MASTERCARD", last4: "4444", expMonth: 1, expYear: 2029 };
const SOURCE = "cnon:new-card";
/** The card a member enters when a save got no answer. */
const OTHER_SOURCE = "cnon:another-card";

const en = createTranslator("en");

let repo: InMemoryRepository;
let payments: FakePayments;
let email: FakeEmail;
let product: ProductWithOptions;
let ada: { member: Member; customerId: string; subscriptionId: string };

beforeEach(async () => {
  repo = new InMemoryRepository();
  payments = new FakePayments();
  email = new FakeEmail();
  product = repo.addProduct({
    name: "Supper Club",
    cap: 50,
    firstPickupDate: FIRST,
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [
      {
        name: "How many people?",
        position: 1,
        options: [
          { name: "2 people", priceCents: 5000, position: 1 },
          { name: "3–4 people", priceCents: 8000, position: 2 },
        ],
      },
      { name: "Which menu?", position: 2, options: [{ name: "Standard", priceCents: 0, position: 1 }] },
    ],
  });
  ada = await subscriber();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Ada: a member with a Square customer, her signup for January 3 at 5000 paid, with OLD_CARD on file. */
async function subscriber() {
  const saved = await repo.saveAccount({ email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
  const customerId = payments.addCustomer({ email: saved.email, createdAt: SIGNED_UP_AT, updatedAt: SIGNED_UP_AT }).id;
  await repo.setMemberSquareCustomer(saved.id, customerId);
  const choices = Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
  const signup = await repo.savePendingSignup({
    memberId: saved.id,
    productId: product.id,
    choices,
    firstChargeCents: 5000,
    weeklyCents: 5000,
    pickupDate: FIRST,
    consentText: "I agree to a weekly charge until I cancel.",
    consentAt: SIGNED_UP_AT,
  });
  expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_SIGNUP", 5000, SIGNED_UP_AT, OLD_CARD)).toBe("confirmed");
  const member = await repo.findMemberById(saved.id);
  if (!member) throw new Error("the member just saved is gone");
  return { member, customerId, subscriptionId: signup.subscriptionId };
}

/** Issue 297: Ada's picks, the first option of each type, named, in option-type order. */
const ADA_PICKS = [
  { typeName: "How many people?", optionName: "2 people" },
  { typeName: "Which menu?", optionName: "Standard" },
];

/** Issue 297: what Ada's row's charge carries besides the payment: the line chargeLine gives the row, and the key orderKey gives for it. */
const sentFor = (row: { ledgerId: string; amountCents: number; pickupDate: string }) => {
  const named = { ...row, options: ADA_PICKS };
  const line = chargeLine(product, named);
  return { line, orderKey: orderKey(named, line) };
};

/** A declined row for `week`, as a charge run's decline leaves it: attempt 1. Its id. */
const declined = (week: string = JAN_17, cents = 5000): Promise<string> => repo.addLedgerRow(ada.subscriptionId, week, "declined", cents);

const close = (week: string) => repo.closePickupWeek(product.id, week, "Kitchen flooded", CLOSED_AT);

const deps = (clock: () => Date = () => PAID_AT) => ({ repo, payments, email, siteUrl: SITE_URL, clock });

const update = (sourceId: string = SOURCE, clock?: () => Date): Promise<UpdateCardResult> => updateCard(deps(clock), { memberId: ada.member.id, sourceId });

/** Ada saves again, with the new card a second card entry gives, twenty minutes on unless told. */
const again = (sourceId: string = OTHER_SOURCE, now: Date = minutesOn(20)): Promise<UpdateCardResult> => update(sourceId, () => now);

const run = (clock: () => Date = () => PAID_AT) =>
  runCharges({ repo, payments, email, now: NOW, clock, siteUrl: SITE_URL, accountUrl: `${SITE_URL}/account`, cardUrl: `${SITE_URL}/account/card` });

const AS_ADA = (): Actor => ({ member: ada.member.id });

/** The card on file: its brand and last four. */
const onFile = () => repo.findSubscriptionCard(ada.subscriptionId);
const OLD_ON_FILE = { brand: OLD_CARD.brand, last4: OLD_CARD.last4 };
/** FakePayments saves every card as its sandbox Visa ending 1111. */
const NEW_ON_FILE = { brand: "VISA", last4: "1111" };

/** Ada's declined rows, oldest week first: each id and attempt. */
const declinedRows = async (): Promise<[string, number][]> =>
  (await repo.listDeclinedCharges(ada.subscriptionId)).map((row): [string, number] => [row.ledgerId, row.attempt]);

/** Ada's rows with a charge to settle, as the charge run lists them: pending ones, and a declined one with its charge out. */
const openRows = async () => (await repo.listPendingCharges(product.id)).filter((row) => row.subscriptionId === ada.subscriptionId);

/** Ada's paid weeks and their amounts, by week. */
const paidWeeks = async (): Promise<[string, number][]> =>
  (await repo.listMemberWeeks(ada.subscriptionId)).paid.map((row): [string, number] => [row.weekOf, row.amountCents]).sort(([a], [b]) => a.localeCompare(b));

/** A card Square refuses to save. */
const refusal = (): PaymentsError => new PaymentsError({ status: 402, category: "PAYMENT_METHOD_ERROR", code: "CARD_DECLINED", detail: SQUARE_TEXT });
const noAnswer = (): Error => new DOMException("The operation timed out.", "TimeoutError");

/** Square declines every charge to the new card's token with `code`. */
function newCardDeclines(code: string): void {
  payments.declineCard(SOURCE, code);
}

/** Every charge, and its resend, gets no answer: Square took neither. */
function chargesGetNoAnswer() {
  return vi.spyOn(payments, "charge").mockRejectedValue(noAnswer());
}

/** Every charge reaches Square and is taken, and its answer is lost: the resend, under the same key, is lost too. */
function chargesTakenWithNoAnswer() {
  const real = payments.charge.bind(payments);
  return vi.spyOn(payments, "charge").mockImplementation(async (input) => {
    await real(input);
    throw noAnswer();
  });
}

/** The receipt the charge run sends for a week, as its member reads it. */
const receipt = (week: PickupWeek, cents: number) => ({
  to: ada.member.email,
  memberId: ada.member.id,
  ...renderEmail("receipt", "en", { amount: formatUsdWhole(cents), date: formatPickupDate(clevelandDate(PAID_AT), "en"), week: weekTitle(en, week, "en") }, SITE_URL),
});

/** The new card the update saved: the first card FakePayments holds. With none saved, a card that matches nothing. */
const newCard = (): Card => payments.cards[0] ?? { id: "no card was saved at Square", brand: "", last4: "", expMonth: 0, expYear: 0 };

/** The first lines `console.error` was called with: the log lines. */
const logLines = (spy: { mock: { calls: unknown[][] } }): unknown[] => spy.mock.calls.map((call) => call[0]);

/** A save whose charge got no answer: the declined row is claimed and left with its charge out. Its id. */
async function leftOut(): Promise<string> {
  const jan17 = await declined();
  chargesGetNoAnswer();
  await update();
  vi.restoreAllMocks();
  return jan17;
}

describe("AC3 — nothing owed: the card is replaced at once", () => {
  it("AC3: with no declined rows, a card Square accepts is saved under the member's Square customer, keyed by the source, and is the subscription's card: saved, nothing charged, no email, no event", async () => {
    const save = vi.spyOn(payments, "saveCard");
    expect(await update()).toEqual({ outcome: "saved" });
    expect(save.mock.calls).toEqual([[expect.objectContaining({ customerId: ada.customerId, sourceId: SOURCE, idempotencyKey: sha256Key(SOURCE) })]]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
    expect(payments.charges).toEqual([]);
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([]);
  });

  it("after a save, the charge run's next firing charges the week to the new card", async () => {
    expect((await update()).outcome).toBe("saved");
    const card = newCard();
    expect(await run()).toMatchObject({ weekOf: JAN_24, enrolled: 1, paid: 1 });
    expect(payments.charges.map((charge) => charge.sourceId)).toEqual([card.id]);
  });
});

describe("AC13 — a closed week's declined row is never charged", () => {
  it("AC13: when the declined row's week was closed, the save is the nothing-owed case: saved, nothing charged, the new card on file, and the row deleted", async () => {
    await declined();
    await close(JAN_17);
    expect(await update()).toEqual({ outcome: "saved" });
    expect(payments.charges).toEqual([]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
    expect(await declinedRows()).toEqual([]);
    expect(await openRows()).toEqual([]);
  });
});

describe("AC4 — Square refuses to save the card", () => {
  it("AC4: with nothing owed: declined, the old card kept, and card_declined with the provider's code as the member, no ledger id", async () => {
    payments.failNext(refusal());
    expect(await update()).toEqual({ outcome: "declined" });
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events()).toEqual([{ kind: "card_declined", memberId: ada.member.id, detail: { code: "CARD_DECLINED" }, actor: AS_ADA() }]);
  });
});

describe("AC5 — the claim, then the charge", () => {
  it("AC5, AC9 (issue 254): by the time the week is charged, the row is still declined, at attempt 2 with its charge out since the clock's moment, the old card still on file and no card saved; the charge is the row's amount to the token, buyer-started, under ledgerId:2 with the ledger id as reference", async () => {
    const jan17 = await declined(JAN_17, 8000);
    const real = payments.charge.bind(payments);
    const atCharge: unknown[] = [];
    vi.spyOn(payments, "charge").mockImplementation(async (input) => {
      atCharge.push(await onFile(), payments.cards, await declinedRows(), (await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt]));
      return real(input);
    });
    await update();
    expect(atCharge).toEqual([OLD_ON_FILE, [], [[jan17, 2]], [[jan17, 2, PAID_AT]]]);
    expect(payments.charges).toEqual([
      {
        customerId: ada.customerId,
        sourceId: SOURCE,
        amountCents: 8000,
        idempotencyKey: `${jan17}:2`,
        referenceId: jan17,
        customerInitiated: true,
        ...sentFor({ ledgerId: jan17, amountCents: 8000, pickupDate: JAN_17 }),
        result: { outcome: "paid", paymentId: expect.any(String) },
      },
    ]);
  });
});

describe("AC6 — the declined week's charge pays", () => {
  it("AC6: paid with the row's ledger id; the row is paid at its amount, nothing is declined or pending, and the new card is on file", async () => {
    const jan17 = await declined();
    expect(await update()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(await paidWeeks()).toEqual([
      [FIRST, 5000],
      [JAN_17, 5000],
    ]);
    expect(await declinedRows()).toEqual([]);
    expect(await openRows()).toEqual([]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
  });

  it("AC6: the row is confirmed through confirmSignupRows: its ledger id, Square's payment id, its amount, at the clock's reading once the charge is back", async () => {
    const jan17 = await declined(JAN_17, 8000);
    const real = payments.charge.bind(payments);
    let back = false;
    vi.spyOn(payments, "charge").mockImplementation(async (input) => {
      const answer = await real(input);
      back = true;
      return answer;
    });
    const confirm = vi.spyOn(repo, "confirmSignupRows");
    expect((await update(SOURCE, () => (back ? PAID_AT : NOW))).outcome).toBe("paid");
    const [charged] = payments.charges;
    const paymentId = charged?.result.outcome === "paid" ? charged.result.paymentId : "no payment";
    expect(confirm.mock.calls).toEqual([[jan17, paymentId, 8000, PAID_AT, newCard()]]);
  });

  it("AC6: the receipt goes out, the charge run's receipt: the amount, the day charged and the week's days; nothing is recorded", async () => {
    await declined(JAN_17, 8000);
    expect((await update()).outcome).toBe("paid");
    expect(email.sent).toEqual([receipt(pickupWeek(product, JAN_17, null), 8000)]);
    expect(repo.events()).toEqual([]);
  });

  it("a moved week's receipt names it by its moved days", async () => {
    await declined();
    const moved = { weekOf: JAN_17, closedAt: null, note: null, firstDay: "2027-01-16", lastDay: JAN_17 };
    await repo.savePickupWeek(product.id, moved);
    expect((await update()).outcome).toBe("paid");
    expect(email.sent).toEqual([receipt(pickupWeek(product, JAN_17, moved), 5000)]);
  });

  it("AC6: the subscription is no longer locked: the next cutoff's firing enrols its week and charges it to the new card, locking nothing", async () => {
    await declined();
    expect((await update()).outcome).toBe("paid");
    const card = newCard();
    expect(await run()).toMatchObject({ weekOf: JAN_24, enrolled: 1, paid: 1, locked: 0 });
    expect(payments.charges.map((charge) => [charge.amountCents, charge.sourceId, charge.result.outcome])).toEqual([
      [5000, SOURCE, "paid"],
      [5000, card.id, "paid"],
    ]);
  });

  it("every write and event the update makes runs as the member", async () => {
    await declined();
    newCardDeclines("INSUFFICIENT_FUNDS");
    const actors: Actor[] = [];
    const realWithActor = repo.withActor.bind(repo);
    vi.spyOn(repo, "withActor").mockImplementation((async (actor: Actor, fn: (scoped: InMemoryRepository) => Promise<unknown>) => {
      actors.push(actor);
      return realWithActor(actor, fn as never);
    }) as never);
    expect((await update()).outcome).toBe("declined");
    expect(actors.length).toBeGreaterThan(0);
    expect(actors).toEqual(actors.map(AS_ADA));
    expect(repo.events().map((event) => event.actor)).toEqual([AS_ADA()]);
  });
});

describe("AC8 — the declined week's charge gets no answer", () => {
  it("AC8: a charge and its resend with no answer: unknown; the row stays declined under its key with its charge out, the old card on file, charge_outcome_unknown records its ledger id as the member, and no email is sent", async () => {
    const jan17 = await declined();
    const charge = chargesGetNoAnswer();
    expect(await update()).toEqual({ outcome: "unknown" });
    expect(charge).toHaveBeenCalledTimes(2);
    expect(charge.mock.calls[1]).toEqual(charge.mock.calls[0]);
    expect(charge.mock.calls[0]?.[0]).toMatchObject({ idempotencyKey: `${jan17}:2` });
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([{ kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId: jan17 }, actor: AS_ADA() }]);
  });
});

describe("AC9 — saving again while the charge is out", () => {
  it("AC9: Square is asked first, for a payment under the row's reference since the subscription was made; one it took is confirmed without a second charge: paid, and the receipt goes out once", async () => {
    const jan17 = await declined();
    chargesTakenWithNoAnswer();
    await update();
    vi.restoreAllMocks();
    const [row] = await openRows();
    const lookup = vi.spyOn(payments, "findPaymentByReference");
    const charge = vi.spyOn(payments, "charge");
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(lookup.mock.calls).toEqual([[{ referenceId: jan17, since: row?.createdAt }]]);
    expect(charge).not.toHaveBeenCalled();
    expect(payments.charges).toHaveLength(1);
    expect(await paidWeeks()).toEqual([
      [FIRST, 5000],
      [JAN_17, 5000],
    ]);
    expect(email.sent).toEqual([receipt(pickupWeek(product, JAN_17, null), 5000)]);
  });

  it("AC9: with no payment found, only after the lookup is the row charged, under the same key, on the new card: paid", async () => {
    const jan17 = await leftOut();
    const lookup = vi.spyOn(payments, "findPaymentByReference");
    const charge = vi.spyOn(payments, "charge");
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.invocationCallOrder[0]).toBeLessThan(charge.mock.invocationCallOrder[0] ?? 0);
    expect(payments.charges).toEqual([
      {
        customerId: ada.customerId,
        sourceId: OTHER_SOURCE,
        amountCents: 5000,
        idempotencyKey: `${jan17}:2`,
        referenceId: jan17,
        customerInitiated: true,
        ...sentFor({ ledgerId: jan17, amountCents: 5000, pickupDate: JAN_17 }),
        result: { outcome: "paid", paymentId: expect.any(String) },
      },
    ]);
    expect(await paidWeeks()).toEqual([
      [FIRST, 5000],
      [JAN_17, 5000],
    ]);
  });

  it("AC9: the second save declined: declined, the row declined, the old card on file, card_declined with its ledger id and code, no email", async () => {
    const jan17 = await leftOut();
    payments.declineCard(OTHER_SOURCE, "GENERIC_DECLINE");
    expect(await again()).toEqual({ outcome: "declined" });
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([
      expect.objectContaining({ kind: "charge_outcome_unknown", detail: { ledgerId: jan17 } }),
      { kind: "card_declined", memberId: ada.member.id, detail: { ledgerId: jan17, code: "GENERIC_DECLINE" }, actor: AS_ADA() },
    ]);
  });

  it("AC9 [you]: a row whose week was closed after its charge went out is still charged by a second save, and its confirm grants the week credit", async () => {
    const jan17 = await leftOut();
    await close(JAN_17);
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges.map((charge) => charge.referenceId)).toEqual([jan17]);
    expect((await repo.listMemberWeeks(ada.subscriptionId)).weekCredits).toEqual([{ grantedForWeek: JAN_17 }]);
  });
});

describe("AC10 — a save while a charge is out", () => {
  it("AC10, AC12 (issue 254): a second save while the claimed row's charge is out: its card is charged under that charge's key, and pays; no event of its own", async () => {
    const jan17 = await leftOut();
    const charge = vi.spyOn(payments, "charge");
    expect(await update(OTHER_SOURCE)).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(charge.mock.calls.map(([input]) => [input.sourceId, input.idempotencyKey])).toEqual([[OTHER_SOURCE, `${jan17}:2`]]);
    expect(await openRows()).toEqual([]);
    expect(repo.events().map((event) => event.kind)).toEqual(["charge_outcome_unknown"]);
  });

  it("AC12 (issue 254): a charge out comes before the weekly run's pending row: a save settles the one that is out, and the run's row stays", async () => {
    const jan17 = await leftOut();
    const jan24 = await repo.addLedgerRow(ada.subscriptionId, JAN_24, "pending", 5000);
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt])).toEqual([[jan24, 1]]);
  });

  it.each(["", "CASH", "EXTERNAL"])("AC12 (issue 254): a sourceId of '%s' while a charge is out is error: Square is not asked, nothing is sent, the row as it was", async (word) => {
    const jan17 = await leftOut();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const lookup = vi.spyOn(payments, "findPaymentByReference");
    const charge = vi.spyOn(payments, "charge");
    expect(await again(word)).toEqual({ outcome: "error" });
    expect(lookup).not.toHaveBeenCalled();
    expect(charge).not.toHaveBeenCalled();
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
  });
});

describe("AC11 — a failure before any charge is sent", () => {
  it("AC11: the claim failing: error, logged as the card update's, nothing charged or saved, the old card on file, the row declined at its attempt, and no event at all", async () => {
    const jan17 = await declined();
    vi.spyOn(repo, "claimCardUpdate").mockRejectedValueOnce(new Error("the claim failed"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await update()).toEqual({ outcome: "error" });
    expect(logLines(logged)).toContain("card update step failed");
    expect(payments.charges).toEqual([]);
    expect(payments.cards).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(await declinedRows()).toEqual([[jan17, 1]]);
    expect(repo.events()).toEqual([]);
  });

  it("AC6, AC12 (issue 254): a second save's lookup failing: unknown, logged, nothing charged, the row's charge still out as it was, and charge_outcome_unknown recorded again", async () => {
    const jan17 = await leftOut();
    vi.spyOn(payments, "findPaymentByReference").mockRejectedValueOnce(new Error("Square's lookup failed"));
    const charge = vi.spyOn(payments, "charge");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await again()).toEqual({ outcome: "unknown" });
    expect(logLines(logged)).toContain("card update step failed");
    expect(charge).not.toHaveBeenCalled();
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
    expect(repo.events()).toEqual([
      expect.objectContaining({ kind: "charge_outcome_unknown", detail: { ledgerId: jan17 } }),
      { kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId: jan17 }, actor: AS_ADA() },
    ]);
  });

  it("AC11, AC13 (issue 254): with nothing owed, a subscription cancelled while Square saved the card: error, nothing charged, the old card on file, no event", async () => {
    const save = payments.saveCard.bind(payments);
    vi.spyOn(payments, "saveCard").mockImplementation(async (input) => {
      await repo.cancelSubscription(ada.subscriptionId, NOW);
      return save(input);
    });
    expect(await update()).toEqual({ outcome: "error" });
    expect(payments.charges).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events()).toEqual([]);
  });
});

// Issue 254: with a week owed the token is charged, then the card is saved from the payment; with nothing owed the card is
// saved alone. What settling a paid charge saves, confirms and records is settlePaid's (src/ledger-charge.test.ts); what the
// claim, replaceSubscriptionCard and abandonCharge decide and write is the repository's. Here each goes through once.
describe("issue 254 — charge the token, then save the card", () => {
  const dead = (code = "CARD_TOKEN_EXPIRED"): PaymentsError => new PaymentsError({ status: 400, category: "INVALID_REQUEST_ERROR", code, detail: SQUARE_TEXT });
  const paymentId = (): string => {
    const result = payments.charges[0]?.result;
    return result?.outcome === "paid" ? result.paymentId : "no payment";
  };

  it("AC9 (issue 254): a blank sourceId is error: nothing is charged or saved, and the row stays declined at its attempt", async () => {
    const jan17 = await declined();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await update("")).toEqual({ outcome: "error" });
    expect(payments.charges).toEqual([]);
    expect(payments.cards).toEqual([]);
    expect(await declinedRows()).toEqual([[jan17, 1]]);
    expect(await openRows()).toEqual([]);
  });

  // Square's CreatePayment takes these two words as money received outside Square, so a browser's text must never be one.
  it.each(["CASH", "EXTERNAL"])("AC9 (issue 254): a sourceId of %s with a week owed is error, as a blank one is: nothing is charged or saved, and the row stays declined at its attempt", async (word) => {
    const jan17 = await declined();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const charge = vi.spyOn(payments, "charge");
    const save = vi.spyOn(payments, "saveCard");
    const result = await update(word);
    expect(charge).not.toHaveBeenCalled();
    expect(result).toEqual({ outcome: "error" });
    expect(save).not.toHaveBeenCalled();
    expect(await declinedRows()).toEqual([[jan17, 1]]);
    expect(await openRows()).toEqual([]);
  });

  it.each(["CASH", "EXTERNAL"])("AC13 (issue 254): a sourceId of %s with nothing owed is error, as a blank one is: nothing is charged, and no save is sent to Square", async (word) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const charge = vi.spyOn(payments, "charge");
    const save = vi.spyOn(payments, "saveCard");
    const result = await update(word);
    expect(save).not.toHaveBeenCalled();
    expect(charge).not.toHaveBeenCalled();
    expect(result).toEqual({ outcome: "error" });
    expect(await onFile()).toEqual(OLD_ON_FILE);
  });

  it("AC10 (issue 254): a paid charge's card is saved once, from the payment's id, under its SHA-256, and replaces the card on file; a closed week's declined row is deleted; the receipt goes once", async () => {
    const jan17 = await declined();
    await declined(JAN_24);
    await close(JAN_24);
    const save = vi.spyOn(payments, "saveCard");
    expect(await update()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(save.mock.calls).toStrictEqual([[{ customerId: ada.customerId, sourceId: paymentId(), idempotencyKey: sha256Key(paymentId()) }]]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
    expect(await declinedRows()).toEqual([]);
    expect(email.sent).toEqual([receipt(pickupWeek(product, JAN_17, null), 5000)]);
  });

  it("AC10 (issue 254): a paid charge whose card Square refuses to save: paidNoCard with the ledger id, the row paid, the old card off file, a closed week's declined row kept, card_not_saved as the member, and the receipt once", async () => {
    const jan17 = await declined();
    const closed = await declined(JAN_24);
    await close(JAN_24);
    vi.spyOn(payments, "saveCard").mockRejectedValueOnce(refusal());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await update()).toEqual({ outcome: "paidNoCard", ledgerId: jan17 });
    expect((await paidWeeks()).map(([week]) => week)).toEqual([FIRST, JAN_17]);
    expect(await onFile()).toBeNull();
    expect(await declinedRows()).toEqual([[closed, 1]]);
    expect(repo.events()).toEqual([{ kind: "card_not_saved", memberId: ada.member.id, detail: { ledgerId: jan17, paymentId: paymentId(), code: "CARD_DECLINED" }, actor: AS_ADA() }]);
    expect(email.sent).toEqual([receipt(pickupWeek(product, JAN_17, null), 5000)]);
  });

  it("AC10 (issue 254): a failed save whose row another confirm paid meanwhile is paid, with no card_not_saved and no second receipt", async () => {
    const jan17 = await declined();
    vi.spyOn(payments, "saveCard").mockImplementationOnce(async () => {
      await repo.confirmSignupRows(jan17, paymentId(), 5000, PAID_AT);
      throw refusal();
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await update()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect((await paidWeeks()).map(([week]) => week)).toEqual([FIRST, JAN_17]);
    expect(repo.events()).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("AC11 (issue 254): a declined charge: declined, the row declined at its new attempt, no card saved and the old one on file, card_declined with the ledger id and code once as the member, no email", async () => {
    const jan17 = await declined();
    newCardDeclines("INSUFFICIENT_FUNDS");
    expect(await update()).toEqual({ outcome: "declined" });
    expect(payments.charges.map((charge) => [charge.idempotencyKey, charge.result.outcome])).toEqual([[`${jan17}:2`, "declined"]]);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect(await openRows()).toEqual([]);
    expect(payments.cards).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([{ kind: "card_declined", memberId: ada.member.id, detail: { ledgerId: jan17, code: "INSUFFICIENT_FUNDS" }, actor: AS_ADA() }]);
  });

  it("AC11 (issue 254): a decline that comes back once a later attempt is out ends nothing: the row keeps the newer charge", async () => {
    const jan17 = await declined();
    newCardDeclines("INSUFFICIENT_FUNDS");
    const real = payments.charge.bind(payments);
    vi.spyOn(payments, "charge").mockImplementationOnce(async (input) => {
      const answer = await real(input);
      expect(await repo.restartCharge(jan17, 2, PAID_AT, minutesOn(10))).toEqual({ attempt: 3, sentAt: minutesOn(10) });
      return answer;
    });
    await update();
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 3, minutesOn(10)]]);
  });

  it("AC12 (issue 254): a second save that finds the payment saves the card from it: paid, nothing more charged, the new card on file", async () => {
    const jan17 = await declined();
    chargesTakenWithNoAnswer();
    await update();
    vi.restoreAllMocks();
    const save = vi.spyOn(payments, "saveCard");
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges).toHaveLength(1);
    expect(save.mock.calls.map(([input]) => input.sourceId)).toEqual([paymentId()]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
  });

  it("AC12 (issue 254): a second save that finds none sends the charge again on its own card and nothing else changed, and saves the card from the payment it makes", async () => {
    const jan17 = await declined();
    const out = chargesGetNoAnswer();
    await update();
    const sent = out.mock.calls[0]?.[0];
    vi.restoreAllMocks();
    const charge = vi.spyOn(payments, "charge");
    expect(await again()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(sent).toMatchObject({ sourceId: SOURCE, customerInitiated: true });
    expect(charge.mock.calls).toEqual([[{ ...sent, sourceId: OTHER_SOURCE }]]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
  });

  it("AC12 (issue 254): a save that finds its charge taken over by another since the claim is unknown: nothing sent, the other's mark kept, and the outcome recorded", async () => {
    const jan17 = await leftOut();
    const real = payments.findPaymentByReference.bind(payments);
    vi.spyOn(payments, "findPaymentByReference").mockImplementationOnce(async (input) => {
      const found = await real(input);
      expect(await repo.markChargeSent(jan17, 2, PAID_AT, minutesOn(20))).toEqual(minutesOn(20));
      return found;
    });
    const charge = vi.spyOn(payments, "charge");
    expect(await again()).toEqual({ outcome: "unknown" });
    expect(charge).not.toHaveBeenCalled();
    expect((await openRows()).map((row) => row.chargeSentAt)).toEqual([minutesOn(20)]);
    expect(repo.events().map((event) => event.kind)).toEqual(["charge_outcome_unknown", "charge_outcome_unknown"]);
  });

  it("AC12 (issue 254): a second save whose charge answers a dead token: error after one send, the row still declined with the charge before it out, the old card on file, and no event of its own", async () => {
    const jan17 = await leftOut();
    const charge = vi.spyOn(payments, "charge").mockRejectedValue(dead());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await again()).toEqual({ outcome: "error" });
    expect(charge).toHaveBeenCalledTimes(1);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events().map((event) => event.kind)).toEqual(["charge_outcome_unknown"]);
  });

  it("AC12 (issue 254): the next save after a dead token over a charge that is out is charged under that charge's key with the new token, and pays", async () => {
    const jan17 = await leftOut();
    vi.spyOn(payments, "charge").mockRejectedValueOnce(dead());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await again();
    expect(await again("cnon:third-card")).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges).toMatchObject([{ idempotencyKey: `${jan17}:2`, sourceId: "cnon:third-card" }]);
  });

  it("AC12 (issue 254): a dead token whose row another tab settled first is unknown", async () => {
    await declined();
    vi.spyOn(payments, "charge").mockRejectedValueOnce(dead());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const abandon = vi.spyOn(repo, "abandonCharge").mockResolvedValueOnce(null);
    expect(await update()).toEqual({ outcome: "unknown" });
    expect(abandon).toHaveBeenCalledTimes(1);
  });

  it("AC12 (issue 254): a dead token on the first Save is error after one send: the row declined at its attempt with no charge out, the old card on file, and no event", async () => {
    const jan17 = await declined();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const charge = vi.spyOn(payments, "charge").mockRejectedValue(dead());
    expect(await update()).toEqual({ outcome: "error" });
    expect(charge).toHaveBeenCalledTimes(1);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect(await openRows()).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events()).toEqual([]);
  });

  it("AC13 (issue 254): with nothing owed, a row that went pending while Square saved the card: unknown, nothing charged, the old card on file, no event", async () => {
    const save = payments.saveCard.bind(payments);
    vi.spyOn(payments, "saveCard").mockImplementationOnce(async (input) => {
      await repo.addLedgerRow(ada.subscriptionId, JAN_24, "pending", 5000);
      return save(input);
    });
    expect(await update()).toEqual({ outcome: "unknown" });
    expect(payments.charges).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events()).toEqual([]);
  });

  it("AC13 (issue 254): with nothing owed, a week declined and claimed by another tab while Square saved the card: unknown, the old card on file, the claimed row's charge still out, no event", async () => {
    const save = payments.saveCard.bind(payments);
    vi.spyOn(payments, "saveCard").mockImplementationOnce(async (input) => {
      await declined();
      expect((await repo.claimCardUpdate(ada.subscriptionId, NOW)).kind).toBe("claimed");
      return save(input);
    });
    expect(await update()).toEqual({ outcome: "unknown" });
    expect(payments.charges).toEqual([]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect((await declinedRows()).map(([, attempt]) => attempt)).toEqual([2]);
    expect((await openRows()).map((row) => row.chargeSentAt)).toEqual([NOW]);
    expect(repo.events()).toEqual([]);
  });

  it("AC20 (issue 254): with no card on file, a pending row with no charge out does not stop a save: saved, nothing charged by it, and the run then charges that row to the new card", async () => {
    const jan17 = await declined();
    expect((await repo.claimCardUpdate(ada.subscriptionId, NOW)).kind).toBe("claimed");
    expect(await repo.confirmSignupRows(jan17, "PAYMENT_NO_CARD", 5000, PAID_AT)).toBe("confirmed");
    expect(await onFile()).toBeNull();
    const jan24 = await repo.addLedgerRow(ada.subscriptionId, JAN_24, "pending", 5000);
    expect(await update("cnon:another-card")).toEqual({ outcome: "saved" });
    expect(payments.charges).toEqual([]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
    expect(await run()).toMatchObject({ weekOf: JAN_24, enrolled: 0, paid: 1, declined: 0 });
    expect(payments.charges.map((charge) => [charge.referenceId, charge.sourceId])).toEqual([[jan24, newCard().id]]);
  });
});

// Issue 254: which errors refuse a charge is isRefusedCharge's (src/ports/payments-refused-charge.test.ts); here one that is
// not a dead token, and one that is no refusal, go through the card update.
describe("issue 254 — Square refuses the charge", () => {
  /** A request Square refuses outright: nothing was charged. */
  const refusedCharge = (): PaymentsError => new PaymentsError({ status: 400, category: "INVALID_REQUEST_ERROR", code: "INVALID_VALUE", detail: SQUARE_TEXT });

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("AC12, AC21 (issue 254): a second save whose charge Square refuses: error after one send, the row declined with the charge before it out, the old card on file, no event of its own; the next save is charged under its key, and pays", async () => {
    const jan17 = await leftOut();
    const charge = vi.spyOn(payments, "charge").mockRejectedValueOnce(refusedCharge());
    expect(await again()).toEqual({ outcome: "error" });
    expect(charge).toHaveBeenCalledTimes(1);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
    expect(await onFile()).toEqual(OLD_ON_FILE);
    expect(repo.events().map((event) => event.kind)).toEqual(["charge_outcome_unknown"]);
    expect(await again("cnon:third-card")).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges).toMatchObject([{ idempotencyKey: `${jan17}:2`, sourceId: "cnon:third-card" }]);
  });

  it("AC12, AC21 (issue 254): a second save under ten minutes on whose key Square says is already used is unknown: the row stays declined with its charge out as it was, under its key", async () => {
    const jan17 = await leftOut();
    const used = new IdempotencyKeyReusedError({ status: 400, category: "INVALID_REQUEST_ERROR", code: "IDEMPOTENCY_KEY_REUSED", detail: SQUARE_TEXT });
    vi.spyOn(payments, "charge").mockRejectedValue(used);
    expect(await again(OTHER_SOURCE, minutesOn(9))).toEqual({ outcome: "unknown" });
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
  });

  it("AC12, AC21 (issue 254): a charge Square refuses on the first Save is error after one send: the row declined at its attempt with no charge out; the next save is charged under the next attempt's key, and pays", async () => {
    const jan17 = await declined();
    const charge = vi.spyOn(payments, "charge").mockRejectedValueOnce(refusedCharge());
    expect(await update()).toEqual({ outcome: "error" });
    expect(charge).toHaveBeenCalledTimes(1);
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    expect(await openRows()).toEqual([]);
    expect(await update(OTHER_SOURCE)).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges).toMatchObject([{ idempotencyKey: `${jan17}:3`, sourceId: OTHER_SOURCE }]);
  });
});

// Issue 254, AC23: each way a member whose card is declined could be charged twice for one week, from the first Save to the
// last answer. The ten minutes, each compare-and-set and every interleaving are takeCharge's (src/ledger-charge.test.ts);
// here one case of each goes through updateCard. `payments.charges` is everything Square took or declined.
describe("AC23 (issue 254) — a declined week is never charged twice", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  /** Every charge Square took or declined: its card, its attempt and what it came to. */
  const taken = () => payments.charges.map((charge) => [charge.sourceId, charge.idempotencyKey.split(":").at(-1), charge.result.outcome]);

  /** The week paid once, with nothing declined or out and the new card on file. */
  const paidOnce = async (): Promise<void> => {
    expect(await declinedRows()).toEqual([]);
    expect(await openRows()).toEqual([]);
    expect(await onFile()).toEqual(NEW_ON_FILE);
    expect((await paidWeeks()).filter(([week]) => week === JAN_17)).toEqual([[JAN_17, 5000]]);
  };

  describe.each<[string, (now: Date) => Promise<unknown>]>([
    ["a second card", async () => undefined],
    ["the charge run, then a second card", (now) => run(() => now)],
  ])("then %s", (_what, beside) => {
    it("AC23: the first charge taken with its answer lost: the week stays declined until it is found, and is paid once, on the first card", async () => {
      const jan17 = await declined();
      const lost = chargesTakenWithNoAnswer();
      expect(await update()).toEqual({ outcome: "unknown" });
      expect(await declinedRows()).toEqual([[jan17, 2]]);
      lost.mockRestore();
      await beside(minutesOn(1));
      await again(OTHER_SOURCE, minutesOn(2));
      expect(taken()).toEqual([[SOURCE, "2", "paid"]]);
      await paidOnce();
    });

    it("AC23: the first charge never reaching Square: Square is asked first, then the second card is charged under the same key, and the week is paid once", async () => {
      const jan17 = await declined();
      const unanswered = chargesGetNoAnswer();
      expect(await update()).toEqual({ outcome: "unknown" });
      unanswered.mockRestore();
      await beside(minutesOn(1));
      const lookup = vi.spyOn(payments, "findPaymentByReference");
      const charge = vi.spyOn(payments, "charge");
      expect(await again(OTHER_SOURCE, minutesOn(2))).toEqual({ outcome: "paid", ledgerId: jan17 });
      expect(lookup.mock.invocationCallOrder[0]).toBeLessThan(charge.mock.invocationCallOrder[0] ?? 0);
      expect(taken()).toEqual([[OTHER_SOURCE, "2", "paid"]]);
      await paidOnce();
    });

    it("AC23: the first charge declined with its answer lost, under ten minutes: unknown, nothing taken, the week still declined; at ten minutes: paid once, under the next key", async () => {
      const jan17 = await declined();
      newCardDeclines("INSUFFICIENT_FUNDS");
      const lost = chargesTakenWithNoAnswer();
      expect(await update()).toEqual({ outcome: "unknown" });
      lost.mockRestore();
      await beside(minutesOn(1));
      expect(await again(OTHER_SOURCE, minutesOn(9))).toEqual({ outcome: "unknown" });
      expect(taken()).toEqual([[SOURCE, "2", "declined"]]);
      expect((await openRows()).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[jan17, 2, PAID_AT]]);
      expect(await again("cnon:third-card", minutesOn(10))).toEqual({ outcome: "paid", ledgerId: jan17 });
      expect(taken()).toEqual([
        [SOURCE, "2", "declined"],
        ["cnon:third-card", "3", "paid"],
      ]);
      await paidOnce();
    });

    it("AC23: Square took the charge and Haul's write failed: the week stays declined until it is found, and is paid once", async () => {
      const jan17 = await declined();
      vi.spyOn(repo, "confirmSignupRows").mockRejectedValueOnce(new Error("write failed"));
      expect(await update()).toEqual({ outcome: "unknown" });
      expect(await declinedRows()).toEqual([[jan17, 2]]);
      await beside(minutesOn(1));
      await again(OTHER_SOURCE, minutesOn(2));
      expect(taken()).toEqual([[SOURCE, "2", "paid"]]);
      await paidOnce();
    });
  });

  it("AC23: two tabs, the second card landing once the first has taken the charge over: the week is paid once", async () => {
    await declined();
    const unanswered = chargesGetNoAnswer();
    await update();
    unanswered.mockRestore();
    const real = payments.charge.bind(payments);
    vi.spyOn(payments, "charge").mockImplementationOnce(async (input) => {
      await again("cnon:third-card", minutesOn(3));
      return real(input);
    });
    await again(OTHER_SOURCE, minutesOn(2));
    expect(taken()).toEqual([["cnon:third-card", "2", "paid"]]);
    await paidOnce();
  });

  it("AC23, AC19, AC20: the run alone after a write that failed finds the payment: paid with nothing more charged, and the week its firing enrols is locked", async () => {
    const jan17 = await declined();
    vi.spyOn(repo, "confirmSignupRows").mockRejectedValueOnce(new Error("write failed"));
    expect(await update()).toEqual({ outcome: "unknown" });
    expect(await declinedRows()).toEqual([[jan17, 2]]);
    const charge = vi.spyOn(payments, "charge");
    expect(await run()).toMatchObject({ weekOf: JAN_24, enrolled: 1, locked: 1, paid: 1, declined: 0, unknown: 0 });
    expect(charge).not.toHaveBeenCalled();
    expect(taken()).toEqual([[SOURCE, "2", "paid"]]);
    await paidOnce();
  });
});

// Issue 297: the card update's charge reaches Square as an order whose line names the product, the picks and the week.
// The line's parts are chargeLine's (src/ledger-charge.test.ts), and the claimed row's picks the repository's
// (src/adapters/charge-run-contract.ts): here the charge the fake records carries them.
describe("AC3 (issue 297) — the card update's charge names what it pays for", () => {
  it("AC3: the declined week's charge carries the line chargeLine gives its row, its own week's, and the key orderKey gives for it", async () => {
    const jan17 = await declined(JAN_17, 8000);
    expect(await update()).toEqual({ outcome: "paid", ledgerId: jan17 });
    const row = { ledgerId: jan17, amountCents: 8000, pickupDate: JAN_17, options: ADA_PICKS };
    const line = chargeLine(product, row);
    expect(payments.charges).toMatchObject([{ line, orderKey: orderKey(row, line) }]);
  });
});

// Issue 316: a week already on the ledger keeps its amount when the mark is set. That the charge sent is the row's amount
// is sendCharge's (src/ledger-charge.test.ts), and that enrolment leaves the row alone the repository's
// (src/adapters/charge-run-contract.ts); here the card update charges the row it claims at its amount.
describe("AC6 (issue 316) — an employee's declined week", () => {
  it("AC6: with the mark set after the week was declined at 5000, the card update charges 5000 and the week is paid at 5000", async () => {
    const jan17 = await declined(JAN_17, 5000);
    expect(await repo.setEmployee(ada.member.id, true)).not.toBeNull();
    repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, "10");
    expect(await update()).toEqual({ outcome: "paid", ledgerId: jan17 });
    expect(payments.charges.map((charge) => charge.amountCents)).toEqual([5000]);
    expect(await paidWeeks()).toEqual([
      [FIRST, 5000],
      [JAN_17, 5000],
    ]);
  });
});
