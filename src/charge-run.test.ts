// Issue 134: runCharges over the three fakes. Who is due and at what amount, which rows are listed, whether a week is
// closed and when a closed week's row may be deleted are the repository's rules, owned by
// src/adapters/charge-run-contract.ts; the week the run enrols is src/pickup-week.test.ts's. Here each rule takes one
// accepted and one rejected case through the run, and the run's own logic is tested: the charge, the lookup, what it
// records, the emails, the actor and the report. A provider that gives no answer is a spy on one method, which falls
// through to the fake once it is spent, as src/signup.test.ts does.
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { FakePayments } from "./adapters/fake-payments.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import { upcomingRows } from "./account-weeks.js";
import { CHARGE_RUN_ACTOR, CHARGE_RUN_LEASE, CHARGE_RUN_LEASE_MS, runCharges, type ChargeRunReport } from "./charge-run.js";
import { renderEmail } from "./email-templates.js";
import { createTranslator, type Language } from "./i18n.js";
import { chargeLine, orderKey } from "./ledger-charge.js";
import type { Member } from "./members.js";
import { formatUsdWhole } from "./money.js";
import { formatPickupDate, pickupWeek, upcomingWeeks, weekTitle } from "./pickup-week.js";
import { EmailSendError, type EmailMessage } from "./ports/email.js";
import { PaymentsError } from "./ports/payments.js";
import type { Actor, PendingCharge, PendingSignup } from "./ports/repository.js";
import { priceOfChoices, type ProductWithOptions } from "./products.js";
import { errorFields } from "./record-event.js";
import { EMPLOYEE_DISCOUNT_PERCENT_KEY } from "./settings.js";
import { deliverSignupConfirmation } from "./signup-email.js";

// The Supper Club's weeks: January 3 is the first. January 10's cutoff is the end of Monday the 4th in Cleveland,
// 2027-01-05T05:00Z; January 17's is 2027-01-12T05:00Z.
const FIRST = "2027-01-03";
const WEEK = "2027-01-10";
const NEXT = "2027-01-17";
const SIGNED_UP_AT = new Date("2026-12-01T15:00:00.000Z");
/** Tuesday January 5, 07:00 in Cleveland: January 10's cutoff has passed, January 17's has not. */
const RUN_AT = new Date("2027-01-05T12:00:00.000Z");
/** The clock once a charge's answer is back, the same Cleveland day as RUN_AT. */
const PAID_AT = new Date("2027-01-05T12:00:30.000Z");
const CLOSED_AT = new Date("2027-01-05T18:00:00.000Z");
const SITE_URL = "https://members.example.test";
const ACCOUNT_URL = "https://members.example.test/account";
/** Issue 145: the decline email's link, Update your card. */
const CARD_URL = "https://members.example.test/account/card";
const SQUARE_TEXT = "Authorization error: the reason Square gave, for member 4242";
const CHARGE_RUN: Actor = { system: "charge-run" };

let repo: InMemoryRepository;
let payments: FakePayments;
let email: FakeEmail;
let product: ProductWithOptions;
let members = 0;

beforeEach(() => {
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
      {
        name: "Which menu?",
        position: 2,
        options: [
          { name: "Standard", priceCents: 0, position: 1 },
          { name: "Vegan", priceCents: 500, position: 2 },
        ],
      },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The picks at these positions. */
const picks = (size = 0, menu = 0): Record<string, string> => {
  const [sizes, menus] = product.optionTypes;
  return {
    [sizes?.id ?? "no size type"]: sizes?.options[size]?.id ?? "no such size",
    [menus?.id ?? "no menu type"]: menus?.options[menu]?.id ?? "no such menu",
  };
};

type Subscriber = { member: Member; customerId: string; cardId: string | null; sourceId: string; signup: PendingSignup };

/**
 * A member with a Square customer, unless `customer` is false (issue 150; then `card` must be false too), and a signup
 * for `firstWeek` at `choices`: the first week paid (the subscription active), with a card saved at Square on file unless
 * `card` is false; or, when `paid` is false, a stranded signup, its charge out since SIGNED_UP_AT. Each is created a moment after
 * the last, so the run's order between them is fixed.
 */
async function subscriber({
  language = "en",
  choices = picks(),
  firstWeek = FIRST,
  card = true,
  paid = true,
  customer = true,
}: { language?: Language; choices?: Record<string, string>; firstWeek?: string; card?: boolean; paid?: boolean; customer?: boolean } = {}): Promise<Subscriber> {
  await new Promise((resolve) => setTimeout(resolve, 2));
  const n = ++members;
  const emailAddress = `member-${n}@example.com`;
  const saved = await repo.saveAccount({ email: emailAddress, firstName: `Member${n}`, lastName: "Lovelace", phone: "216-555-0100", language });
  const customerId = customer ? payments.addCustomer({ email: emailAddress, createdAt: SIGNED_UP_AT, updatedAt: SIGNED_UP_AT }).id : "no customer";
  if (customer) await repo.setMemberSquareCustomer(saved.id, customerId);
  const priceCents = priceOfChoices(product, choices);
  const signup = await repo.savePendingSignup({
    memberId: saved.id,
    productId: product.id,
    choices,
    firstChargeCents: priceCents,
    weeklyCents: priceCents,
    pickupDate: firstWeek,
    consentText: "I agree to a weekly charge until I cancel.",
    consentAt: SIGNED_UP_AT,
  });
  const sourceId = `cnon:card-${n}`;
  let cardId: string | null = null;
  if (paid) {
    const onFile = card ? await payments.saveCard({ customerId, sourceId, idempotencyKey: `card-${n}` }) : undefined;
    cardId = onFile?.id ?? null;
    expect(await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_SIGNUP_${n}`, priceCents, SIGNED_UP_AT, onFile)).toBe("confirmed");
  } else if (card) {
    await repo.startSignupCharge(signup.subscriptionId, SIGNED_UP_AT);
  }
  const member = await repo.findMemberById(saved.id);
  if (!member) throw new Error("the member just saved is gone");
  return { member, customerId, cardId, sourceId, signup };
}

const run = (now: Date = RUN_AT, clock: () => Date = () => PAID_AT): Promise<ChargeRunReport> =>
  runCharges({ repo, payments, email, now, clock, siteUrl: SITE_URL, accountUrl: ACCOUNT_URL, cardUrl: CARD_URL });

const report = (over: Partial<ChargeRunReport> = {}): ChargeRunReport => ({
  weekOf: WEEK,
  enrolled: 0,
  paid: 0,
  declined: 0,
  unknown: 0,
  dropped: 0,
  // Issue 174: every report carries skipped; false on a run that held the lease.
  skipped: false,
  // Issue 196: the rows enrolWeek wrote locked; a subset of enrolled.
  locked: 0,
  ...over,
});

const paidWeeks = async (who: Subscriber): Promise<string[]> =>
  (await repo.listMemberWeeks(who.signup.subscriptionId)).paid.map((row) => row.weekOf).sort();

const pendingIds = async (): Promise<string[]> => (await repo.listPendingCharges(product.id)).map((row) => row.ledgerId);

const close = (week: string = WEEK) => repo.closePickupWeek(product.id, week, "Kitchen flooded", CLOSED_AT);

const noAnswer = (): Error => new DOMException("The operation timed out.", "TimeoutError");
const outage = (): PaymentsError => new PaymentsError({ status: 503, category: "API_ERROR", code: "SERVICE_UNAVAILABLE", detail: SQUARE_TEXT });
const throttled = (): PaymentsError => new PaymentsError({ status: 429, category: "RATE_LIMIT_ERROR", code: "RATE_LIMITED", detail: SQUARE_TEXT });

/** `times` charges get no answer, and Square took none of them. */
function chargeGetsNoAnswer(times: number, error: () => Error = noAnswer) {
  const charge = vi.spyOn(payments, "charge");
  for (let i = 0; i < times; i++) charge.mockRejectedValueOnce(error());
  return charge;
}

/** `times` charges reach Square, which takes the payment, and the reply is lost on the way back. */
function chargeReplyIsLost(times: number) {
  const real = payments.charge.bind(payments);
  const charge = vi.spyOn(payments, "charge");
  for (let i = 0; i < times; i++) {
    charge.mockImplementationOnce(async (input) => {
      await real(input);
      throw noAnswer();
    });
  }
  return charge;
}

/** What `listPendingCharges` held at each charge, read as the charge goes out; the charge then goes to the fake. */
function pendingAtEachCharge(): PendingCharge[][] {
  const real = payments.charge.bind(payments);
  const seen: PendingCharge[][] = [];
  vi.spyOn(payments, "charge").mockImplementation(async (input) => {
    seen.push(await repo.listPendingCharges(product.id));
    return real(input);
  });
  return seen;
}

/** Issue 341: whom a message is for and which email it is. */
const tagOf = ({ memberId, template }: EmailMessage) => ({ memberId, template });

/** Issue 297: what a row's charge carries besides the payment: the line chargeLine gives the row, and the key orderKey gives for it. */
const sentFor = (row: PendingCharge | PendingSignup) => {
  const line = chargeLine(product.name, row);
  return { line, orderKey: orderKey(row, line) };
};

/** Square took the stranded signup's charge earlier, under the key and reference signup sends. */
async function squareTookSignup(who: Subscriber, amountCents: number = who.signup.amountCents): Promise<void> {
  await payments.charge({
    customerId: who.customerId,
    sourceId: who.sourceId,
    amountCents,
    idempotencyKey: amountCents === who.signup.amountCents ? `${who.signup.ledgerId}:1` : "an-earlier-try",
    referenceId: who.signup.ledgerId,
    customerInitiated: true,
    ...sentFor({ ...who.signup, amountCents }),
  });
}

describe("AC1, AC2 — who the run enrols", () => {
  it("AC1: a subscription due the week gets a pending row for it, written before the charge, and that row is what is charged and paid", async () => {
    const ada = await subscriber();
    const seen = pendingAtEachCharge();
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(seen).toEqual([[expect.objectContaining({ subscriptionId: ada.signup.subscriptionId, pickupDate: WEEK, amountCents: 5000, attempt: 1 })]]);
    expect(payments.charges.map((charge) => charge.referenceId)).toEqual([seen[0]?.[0]?.ledgerId]);
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
  });

  it("AC1: a subscription cancelled after the week's cutoff, before the run, is due it as of the cutoff: charged and paid", async () => {
    const ada = await subscriber();
    expect(await repo.cancelSubscription(ada.signup.subscriptionId, new Date("2027-01-05T06:00:00.000Z"))).toBe(true);
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
  });

  it("AC2: a subscription that skipped the week gets no row and no charge; another that did not is charged", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    expect(await repo.skipWeek(ada.signup.subscriptionId, WEEK)).toBe(true);
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(payments.charges.map((charge) => charge.customerId)).toEqual([grace.customerId]);
    expect(await paidWeeks(ada)).toEqual([FIRST]);
  });
});

describe("AC3 — the one week the run enrols", () => {
  it("AC3: only the latest week whose cutoff has passed: an earlier week no firing reached stays without rows, and the week after gets none", async () => {
    const ada = await subscriber();
    // Tuesday January 12: January 17's cutoff has passed; January 10's passed a week ago and no firing reached it.
    expect(await run(new Date("2027-01-12T12:00:00.000Z"), () => new Date("2027-01-12T12:00:30.000Z"))).toEqual(report({ weekOf: NEXT, enrolled: 1, paid: 1 }));
    expect(payments.charges).toHaveLength(1);
    expect(await paidWeeks(ada)).toEqual([FIRST, NEXT]);
    // No row stands in the way of a skip of the missed week or of the one after.
    expect(await repo.skipWeek(ada.signup.subscriptionId, WEEK)).toBe(true);
    expect(await repo.skipWeek(ada.signup.subscriptionId, "2027-01-24")).toBe(true);
  });

  it("AC3: before the first Sunday's cutoff the run enrols nothing and only settles: weekOf null, a stranded signup confirmed", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    const before = new Date("2026-12-20T15:00:00.000Z");
    expect(await run(before, () => before)).toEqual(report({ weekOf: null, paid: 1 }));
    expect(await repo.findActiveSubscription(stranded.member.id, product.id)).toEqual({ id: stranded.signup.subscriptionId });
  });
});

describe("AC4 — the charge", () => {
  it("AC4: a pending row is charged for its amount on the subscription's card, to the member's Square customer, key <ledgerId>:<attempt>, referenceId the ledger id", async () => {
    const ada = await subscriber({ choices: picks(1, 1) });
    const seen = pendingAtEachCharge();
    await run();
    const row = seen[0]?.[0];
    expect(row?.ledgerId).toBeDefined();
    if (!row) throw new Error("no row was listed at the charge");
    expect(payments.charges).toEqual([
      {
        customerId: ada.customerId,
        sourceId: ada.cardId,
        amountCents: 8500,
        idempotencyKey: `${row.ledgerId}:1`,
        referenceId: row.ledgerId,
        customerInitiated: false,
        ...sentFor(row),
        result: { outcome: "paid", paymentId: expect.any(String) },
      },
    ]);
  });

  it("AC4: a charge that throws is sent once more at once with the same request, and that answer is the one recorded", async () => {
    const ada = await subscriber();
    const charge = chargeGetsNoAnswer(1);
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(charge).toHaveBeenCalledTimes(2);
    expect(charge.mock.calls[1]).toEqual(charge.mock.calls[0]);
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
    expect(repo.events()).toEqual([]);
  });
});

/**
 * A row the first firing (at RUN_AT) enrolled and got no answer for, then its week closed. With `squareTook`, Square
 * took the payment and the reply was lost; without, Square took nothing. Spies from the first firing are restored.
 */
async function closedAfterNoAnswer({ squareTook, moved }: { squareTook: boolean; moved?: { firstDay: string; lastDay: string } }) {
  const ada = await subscriber();
  if (squareTook) chargeReplyIsLost(2);
  else chargeGetsNoAnswer(2);
  expect(await run()).toEqual(report({ enrolled: 1, unknown: 1 }));
  vi.restoreAllMocks();
  const [ledgerId] = await pendingIds();
  if (moved) await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, ...moved });
  await close(WEEK);
  return { ada, ledgerId: ledgerId ?? "no row was enrolled" };
}

describe("AC4a — a closed week is never charged", () => {
  it("AC4a: a closed week's row is looked up, not charged: none found, it stays pending while the week's pickup is not over", async () => {
    const { ada, ledgerId } = await closedAfterNoAnswer({ squareTook: false });
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    // Monday January 11, the week's last pickup day, in Cleveland.
    expect(await run(new Date("2027-01-11T17:00:00.000Z"))).toEqual(report());
    expect(charge).not.toHaveBeenCalled();
    expect(find.mock.calls).toEqual([[{ referenceId: ledgerId, since: ada.signup.createdAt }]]);
    expect(await pendingIds()).toEqual([ledgerId]);
  });

  it("AC4a, AC6: a payment found for a closed week's row is confirmed: the row paid, its week credit granted, a receipt sent, nothing charged", async () => {
    const { ada, ledgerId } = await closedAfterNoAnswer({ squareTook: true });
    const charge = vi.spyOn(payments, "charge");
    expect(await run(new Date("2027-01-06T15:00:00.000Z"))).toEqual(report({ paid: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
    expect(await repo.listWeekCredits(product.id, WEEK)).toEqual([expect.objectContaining({ subscriptionId: ada.signup.subscriptionId, grantedFor: ledgerId })]);
    expect(email.sent.map((message) => message.to)).toEqual([ada.member.email]);
  });

  it("AC4a: none found once the week's last pickup day is before the run's Cleveland date: the row is deleted and nothing charged", async () => {
    const { ada, ledgerId } = await closedAfterNoAnswer({ squareTook: false });
    // So January 17, whose cutoff has passed by now, enrols nothing to charge.
    expect(await repo.skipWeek(ada.signup.subscriptionId, NEXT)).toBe(true);
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    // Tuesday January 12 in Cleveland: Monday the 11th, the last pickup day, is over.
    expect(await run(new Date("2027-01-12T12:00:00.000Z"))).toEqual(report({ weekOf: NEXT, dropped: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(find.mock.calls).toEqual([[{ referenceId: ledgerId, since: ada.signup.createdAt }]]);
    expect(await pendingIds()).toEqual([]);
    expect(await repo.skipWeek(ada.signup.subscriptionId, WEEK)).toBe(true);
  });

  it("AC4a: the date is Cleveland's: at 23:59 on the last pickup day there, already the next day in UTC, the row is kept", async () => {
    const { ledgerId } = await closedAfterNoAnswer({ squareTook: false });
    const find = vi.spyOn(payments, "findPaymentByReference");
    // 2027-01-12T04:59Z is 23:59 on Monday January 11 in Cleveland.
    expect(await run(new Date("2027-01-12T04:59:00.000Z"))).toEqual(report());
    expect(find).toHaveBeenCalledTimes(1);
    expect(await pendingIds()).toEqual([ledgerId]);
  });

  it("AC4a: a moved week's last pickup day is its moved one: moved to Friday and Saturday, the row goes on Sunday", async () => {
    const { ledgerId } = await closedAfterNoAnswer({ squareTook: false, moved: { firstDay: "2027-01-08", lastDay: "2027-01-09" } });
    expect(ledgerId).not.toBe("no row was enrolled");
    // Sunday January 10 in Cleveland: the ordinary week's Monday is still to come, the moved Saturday is over.
    expect(await run(new Date("2027-01-10T17:00:00.000Z"))).toEqual(report({ dropped: 1 }));
    expect(await pendingIds()).toEqual([]);
  });

  it("AC4a: a lookup that throws is tried once, leaves the row, and records charge_outcome_unknown with the ledger id and the PaymentsError's code, under the charge run", async () => {
    const { ada, ledgerId } = await closedAfterNoAnswer({ squareTook: false });
    const find = vi.spyOn(payments, "findPaymentByReference");
    payments.failNext(outage());
    expect(await run(new Date("2027-01-06T15:00:00.000Z"))).toEqual(report({ unknown: 1 }));
    expect(find).toHaveBeenCalledTimes(1);
    expect(await pendingIds()).toEqual([ledgerId]);
    expect(repo.events()).toEqual([
      // The first firing's: a timeout is not a PaymentsError, so it has no code.
      { kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId }, actor: CHARGE_RUN },
      { kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId, code: "SERVICE_UNAVAILABLE" }, actor: CHARGE_RUN },
    ]);
  });
});

describe("AC5 — a stranded signup is looked up, never charged", () => {
  it("AC5: the payment Square took is found by the ledger id since the subscription's created_at and confirmed: the subscription active, no charge sent", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report({ paid: 1 }));
    expect(find.mock.calls).toEqual([[{ referenceId: stranded.signup.ledgerId, since: stranded.signup.createdAt }]]);
    expect(charge).not.toHaveBeenCalled();
    expect(await repo.findActiveSubscription(stranded.member.id, product.id)).toEqual({ id: stranded.signup.subscriptionId });
    expect(await paidWeeks(stranded)).toEqual([FIRST]);
  });

  it("AC5: none found leaves the row for the member's next submit: no charge, still pending, no email, no event", async () => {
    const stranded = await subscriber({ paid: false });
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report());
    expect(find.mock.calls).toEqual([[{ referenceId: stranded.signup.ledgerId, since: stranded.signup.createdAt }]]);
    expect(charge).not.toHaveBeenCalled();
    expect(await repo.findPendingSignup(stranded.member.id, product.id)).toMatchObject({ ledgerId: stranded.signup.ledgerId, ledgerStatus: "pending" });
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([]);
  });

  it("AC5: a lookup that throws leaves the row and records charge_outcome_unknown with the ledger id alone, under the charge run", async () => {
    const stranded = await subscriber({ paid: false });
    payments.failNext(new Error("socket hang up"));
    expect(await run()).toEqual(report({ unknown: 1 }));
    expect(await repo.findPendingSignup(stranded.member.id, product.id)).toMatchObject({ ledgerStatus: "pending" });
    expect(repo.events()).toEqual([
      { kind: "charge_outcome_unknown", memberId: stranded.member.id, detail: { ledgerId: stranded.signup.ledgerId }, actor: CHARGE_RUN },
    ]);
  });

  it("AC5, AC6: the confirmation is at the clock's reading once the lookup is back", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    const real = payments.findPaymentByReference.bind(payments);
    let back = false;
    vi.spyOn(payments, "findPaymentByReference").mockImplementation(async (input) => {
      const found = await real(input);
      back = true;
      return found;
    });
    // Before the answer, Tuesday January 5 in Cleveland; after it, Wednesday the 6th.
    await run(RUN_AT, () => (back ? new Date("2027-01-06T15:00:00.000Z") : RUN_AT));
    expect((await repo.findSignupConfirmation(stranded.member.id, product.id))?.chargedDate).toBe("2027-01-06");
  });
});

describe("AC6 — the paid answer", () => {
  it("AC6: a charge's paid answer is confirmed with its payment id, the row's amount, at the clock's reading once the charge is back", async () => {
    const ada = await subscriber({ choices: picks(1, 1) });
    const real = payments.charge.bind(payments);
    let back = false;
    vi.spyOn(payments, "charge").mockImplementation(async (input) => {
      const result = await real(input);
      back = true;
      return result;
    });
    const confirm = vi.spyOn(repo, "confirmSignupRows");
    const answeredAt = new Date("2027-01-05T12:01:00.000Z");
    await run(RUN_AT, () => (back ? answeredAt : RUN_AT));
    const [charged] = payments.charges;
    const paymentId = charged?.result.outcome === "paid" ? charged.result.paymentId : "no payment";
    expect(confirm.mock.calls).toEqual([[charged?.referenceId, paymentId, 8500, answeredAt]]);
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
  });

  it("AC6: a week closed while its charge was in flight gets its week credit when the paid answer is confirmed", async () => {
    const ada = await subscriber();
    const real = payments.charge.bind(payments);
    vi.spyOn(payments, "charge").mockImplementationOnce(async (input) => {
      await close(WEEK);
      return real(input);
    });
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    const ledgerId = payments.charges[0]?.referenceId;
    expect(await repo.listWeekCredits(product.id, WEEK)).toEqual([expect.objectContaining({ subscriptionId: ada.signup.subscriptionId, grantedFor: ledgerId })]);
  });

  it('AC6: a charge whose confirm says "mismatch" leaves the row pending, records charge_outcome_unknown with the ledger id, chargedCents and ledgerCents, and sends no email', async () => {
    const ada = await subscriber({ choices: picks(1, 1) });
    vi.spyOn(repo, "confirmSignupRows").mockResolvedValueOnce("mismatch");
    expect(await run()).toEqual(report({ enrolled: 1, unknown: 1 }));
    const ledgerId = payments.charges[0]?.referenceId;
    expect(await pendingIds()).toEqual([ledgerId]);
    expect(repo.events()).toEqual([
      { kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId, chargedCents: 8500, ledgerCents: 8500 }, actor: CHARGE_RUN },
    ]);
    expect(email.sent).toEqual([]);
  });

  it("AC6: a payment found whose amount is not the row's leaves the stranded signup pending, records both amounts, and sends no email", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded, 4200);
    expect(await run()).toEqual(report({ unknown: 1 }));
    expect(await repo.findPendingSignup(stranded.member.id, product.id)).toMatchObject({ ledgerStatus: "pending" });
    expect(repo.events()).toEqual([
      {
        kind: "charge_outcome_unknown",
        memberId: stranded.member.id,
        detail: { ledgerId: stranded.signup.ledgerId, chargedCents: 4200, ledgerCents: 5000 },
        actor: CHARGE_RUN,
      },
    ]);
    expect(email.sent).toEqual([]);
  });
});

describe("AC7 — the receipt", () => {
  const en = createTranslator("en");
  const es = createTranslator("es");

  /** The receipt `who` gets, in their language, for `amount` charged on `date` for `week`. */
  const receipt = (who: Subscriber, values: { amount: string; date: string; week: string }) => ({
    to: who.member.email,
    memberId: who.member.id,
    ...renderEmail("receipt", who.member.language, values, SITE_URL),
  });

  it("AC7: one receipt to the member, in English: the amount, the date charged and the week's days, then the questions line, the sign-off and the footer", async () => {
    const ada = await subscriber({ choices: picks(1, 1) });
    await run();
    const week = weekTitle(en, pickupWeek(WEEK, null), "en");
    const date = formatPickupDate("2027-01-05", "en");
    expect(email.sent).toEqual([receipt(ada, { amount: formatUsdWhole(8500), date, week })]);
  });

  it("AC2 (issue 341): the receipt carries its member's id and receipt", async () => {
    const ada = await subscriber();
    await run();
    expect(email.sent.map(tagOf)).toEqual([{ memberId: ada.member.id, template: "receipt" }]);
  });

  it("AC7: a member whose language is Spanish gets the receipt in Spanish", async () => {
    const ana = await subscriber({ language: "es" });
    await run();
    const week = weekTitle(es, pickupWeek(WEEK, null), "es");
    const date = formatPickupDate("2027-01-05", "es");
    expect(email.sent).toEqual([receipt(ana, { amount: formatUsdWhole(5000), date, week })]);
  });

  it("AC7: a moved week is named by its moved days", async () => {
    const ada = await subscriber();
    await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-09", lastDay: "2027-01-10" });
    await run();
    const moved = weekTitle(en, { weekOf: WEEK, firstDay: "2027-01-09", lastDay: "2027-01-10" }, "en");
    expect(email.sent).toEqual([receipt(ada, { amount: formatUsdWhole(5000), date: formatPickupDate("2027-01-05", "en"), week: moved })]);
  });

  it("AC7: the date charged is the clock's day in Cleveland once the answer is back, not the run's start nor UTC's day", async () => {
    const ada = await subscriber();
    // 03:30Z on January 7 is 22:30 on Wednesday January 6 in Cleveland.
    await run(RUN_AT, () => new Date("2027-01-07T03:30:00.000Z"));
    const week = weekTitle(en, pickupWeek(WEEK, null), "en");
    expect(email.sent).toEqual([receipt(ada, { amount: formatUsdWhole(5000), date: formatPickupDate("2027-01-06", "en"), week })]);
  });

  it("AC7: a stranded signup the run confirms gets the signup confirmation, built from findSignupConfirmation with the caller's links, and no receipt", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    await run();
    const confirmation = await repo.findSignupConfirmation(stranded.member.id, product.id);
    expect(confirmation).not.toBeNull();
    const expected = new FakeEmail();
    if (confirmation) await deliverSignupConfirmation(expected, stranded.member, confirmation, ACCOUNT_URL, SITE_URL);
    expect(email.sent).toEqual(expected.sent);
  });

  it("AC7, AC11: a failed send is logged with its errorFields and never its message, and undoes nothing: the row stays paid and the next member gets theirs", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    vi.spyOn(email, "send").mockRejectedValueOnce(failure);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await run()).toEqual(report({ enrolled: 2, paid: 2 }));
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
    expect(await paidWeeks(grace)).toEqual([FIRST, WEEK]);
    expect(email.sent.map((message) => message.to)).toEqual([grace.member.email]);
    const args = logged.mock.calls.flat();
    expect(args).toContainEqual(expect.objectContaining(errorFields(failure)));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
  });
});

describe("AC8 — a decline", () => {
  it("AC8: a decline turns the row declined and records card_declined with the ledger id and the provider's code under the charge run, and the run goes on", async () => {
    const ada = await subscriber();
    await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "INSUFFICIENT_FUNDS");
    expect(await run()).toEqual(report({ enrolled: 2, paid: 1, declined: 1 }));
    const ledgerId = payments.charges.find((charge) => charge.sourceId === ada.cardId)?.referenceId;
    expect(ledgerId).toBeDefined();
    expect(repo.events()).toEqual([{ kind: "card_declined", memberId: ada.member.id, detail: { ledgerId, code: "INSUFFICIENT_FUNDS" }, actor: CHARGE_RUN }]);
    expect(await paidWeeks(ada)).toEqual([FIRST]);
    expect(await pendingIds()).toEqual([]);
  });

  it("AC8: a later run never charges a declined row again", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    expect(await run()).toEqual(report({ enrolled: 1, declined: 1 }));
    const charge = vi.spyOn(payments, "charge");
    expect(await run(new Date("2027-01-06T15:00:00.000Z"))).toEqual(report());
    expect(charge).not.toHaveBeenCalled();
  });
});

describe("AC9 — no answer", () => {
  it("AC9: no answer after the resend leaves the row pending and records charge_outcome_unknown with the ledger id under the charge run; the next row is still charged", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    const charge = chargeGetsNoAnswer(2);
    expect(await run()).toEqual(report({ enrolled: 2, paid: 1, unknown: 1 }));
    const ledgerId = charge.mock.calls[0]?.[0].referenceId;
    expect(charge.mock.calls[0]?.[0].customerId).toBe(ada.customerId);
    expect(await pendingIds()).toEqual([ledgerId]);
    expect(repo.events()).toEqual([{ kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId }, actor: CHARGE_RUN }]);
    expect(await paidWeeks(grace)).toEqual([FIRST, WEEK]);
  });

  it("AC9: a PaymentsError's code goes in detail.code, so a 429 is countable", async () => {
    const ada = await subscriber();
    const charge = chargeGetsNoAnswer(2, throttled);
    expect(await run()).toEqual(report({ enrolled: 1, unknown: 1 }));
    const ledgerId = charge.mock.calls[0]?.[0].referenceId;
    expect(repo.events()).toEqual([
      { kind: "charge_outcome_unknown", memberId: ada.member.id, detail: { ledgerId, code: "RATE_LIMITED" }, actor: CHARGE_RUN },
    ]);
  });

  it("AC9: the next firing, the week still open, sends the same key again, and the payment Square took comes back as that one, not a second", async () => {
    const ada = await subscriber();
    chargeReplyIsLost(2);
    expect(await run()).toEqual(report({ enrolled: 1, unknown: 1 }));
    const [ledgerId] = await pendingIds();
    vi.restoreAllMocks();
    const charge = vi.spyOn(payments, "charge");
    expect(await run(new Date("2027-01-06T15:00:00.000Z"))).toEqual(report({ paid: 1 }));
    expect(charge.mock.calls.map(([input]) => input.idempotencyKey)).toEqual([`${ledgerId}:1`]);
    expect(payments.charges).toHaveLength(1);
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
    expect(email.sent).toHaveLength(1);
  });
});

describe("AC10 — fired twice over the same state", () => {
  it("AC10: a second run writes no second row, charges nothing and sends no second receipt", async () => {
    await subscriber();
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    const charge = vi.spyOn(payments, "charge");
    expect(await run()).toEqual(report());
    expect(charge).not.toHaveBeenCalled();
    expect(payments.charges).toHaveLength(1);
    expect(email.sent).toHaveLength(1);
  });

  it("AC10: two runs at once enrol one row, charge once and send one receipt: only the run whose confirm answered confirmed emails", async () => {
    await subscriber();
    const reports = await Promise.all([run(), run()]);
    expect(reports.reduce((sum, one) => sum + one.enrolled, 0)).toBe(1);
    expect(reports.reduce((sum, one) => sum + one.paid, 0)).toBe(1);
    expect(payments.charges).toHaveLength(1);
    expect(email.sent).toHaveLength(1);
  });
});

describe("AC11 — the actor and the transactions", () => {
  it("AC11: CHARGE_RUN_ACTOR is the charge run's system actor", () => {
    expect(CHARGE_RUN_ACTOR).toEqual({ system: "charge-run" });
  });

  it("AC11: every withActor call runs under CHARGE_RUN_ACTOR, and no payments or email call starts inside one", async () => {
    await subscriber();
    const declined = await subscriber();
    await subscriber();
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    payments.declineCard(declined.cardId ?? "no card", "GENERIC_DECLINE");

    let depth = 0;
    const actors: Actor[] = [];
    const realWithActor = repo.withActor.bind(repo);
    vi.spyOn(repo, "withActor").mockImplementation((async (actor: Actor, fn: (scoped: InMemoryRepository) => Promise<unknown>) => {
      actors.push(actor);
      depth++;
      try {
        return await realWithActor(actor, fn as never);
      } finally {
        depth--;
      }
    }) as never);
    const insideTransaction: string[] = [];
    const outside: string[] = [];
    const watch = <T extends object>(target: T, method: keyof T & string) => {
      const real = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
      vi.spyOn(target, method as never).mockImplementation((async (...args: unknown[]) => {
        (depth > 0 ? insideTransaction : outside).push(method);
        return real(...args);
      }) as never);
    };
    watch(payments, "charge");
    watch(payments, "findPaymentByReference");
    watch(email, "send");

    await run();
    expect(actors.length).toBeGreaterThan(0);
    expect(actors).toEqual(actors.map(() => CHARGE_RUN));
    expect(outside).toEqual(expect.arrayContaining(["charge", "findPaymentByReference", "send"]));
    expect(insideTransaction).toEqual([]);
  });
});

describe("AC12 — the report", () => {
  it("AC12: a run whose week enrols nobody still names the week, every count zero", async () => {
    expect(await run()).toEqual(report());
  });

  it("AC12: each count is this run's: enrolled what enrolWeek wrote, paid by charge or by lookup, declined, and unknown the events recorded", async () => {
    await subscriber();
    const declined = await subscriber();
    const silent = await subscriber();
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    payments.declineCard(declined.cardId ?? "no card", "GENERIC_DECLINE");
    const real = payments.charge.bind(payments);
    vi.spyOn(payments, "charge").mockImplementation(async (input) => (input.sourceId === silent.cardId ? Promise.reject(noAnswer()) : real(input)));
    expect(await run()).toEqual(report({ enrolled: 3, paid: 2, declined: 1, unknown: 1 }));
    expect(repo.events().filter((event) => event.kind === "charge_outcome_unknown")).toHaveLength(1);
  });
});

// Issue 150: a week credit is spent at enrolment. Which credit, on which subscription, and the 0-cent rule are the
// repository's (src/adapters/charge-run-contract.ts owns the spend's edges); here the run's part: the receipt for each
// row a week credit paid, sent after the enrol commits; that such a row, and a 0-cent one, never reaches the settle;
// the report; and one fixture on which upcomingRows' prediction and the spend agree. The receipt's words are
// src/email-templates.test.ts's; here it is rendered as the run must send it.
describe("issue 150 — a week paid by a week credit", () => {
  const en = createTranslator("en");
  const es = createTranslator("es");
  const JAN_24 = "2027-01-24";
  const TITLE = weekTitle(en, pickupWeek(WEEK, null), "en");

  /** The week credit receipt `who` gets for the week titled `week`, in their language. */
  const weekCreditReceipt = (who: Subscriber, week: string) => ({ to: who.member.email, memberId: who.member.id, ...renderEmail("weekCreditReceipt", who.member.language, { week }, SITE_URL) });

  /** The weeks of `who`'s paid rows a week credit paid. */
  const paidByWeekCredit = async (who: Subscriber): Promise<string[]> =>
    (await repo.listMemberWeeks(who.signup.subscriptionId)).paid.filter((row) => row.weekCredit).map((row) => row.weekOf).sort();

  // In each case below, FIRST, every subscriber's signup week, closes after it was paid: each holds one unspent week
  // credit, which WEEK, the week the run at RUN_AT enrols, takes.

  it("AC3: a week a week credit paid gets the week credit receipt, to the member in English, naming the week, and no other email", async () => {
    const ada = await subscriber();
    await close(FIRST);
    await run();
    expect(email.sent).toEqual([weekCreditReceipt(ada, TITLE)]);
  });

  it("AC2 (issue 341): the week credit receipt carries its member's id and weekCreditReceipt", async () => {
    const ada = await subscriber();
    await close(FIRST);
    await run();
    expect(email.sent.map(tagOf)).toEqual([{ memberId: ada.member.id, template: "weekCreditReceipt" }]);
  });

  it("AC3: a member whose language is Spanish gets it in Spanish", async () => {
    const ana = await subscriber({ language: "es" });
    await close(FIRST);
    await run();
    expect(email.sent).toEqual([weekCreditReceipt(ana, weekTitle(es, pickupWeek(WEEK, null), "es"))]);
  });

  it("AC3: a moved week is named by its moved days, as the receipt names it", async () => {
    const ada = await subscriber();
    await close(FIRST);
    await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-09", lastDay: "2027-01-10" });
    await run();
    expect(email.sent).toEqual([weekCreditReceipt(ada, weekTitle(en, { weekOf: WEEK, firstDay: "2027-01-09", lastDay: "2027-01-10" }, "en"))]);
  });

  it("AC3: a second firing enrols no new row, so it sends no second receipt", async () => {
    const ada = await subscriber();
    await close(FIRST);
    await run();
    expect(await run()).toEqual(report());
    expect(email.sent).toEqual([weekCreditReceipt(ada, TITLE)]);
  });

  it("AC3: a failed send is logged as an email step with its errorFields, never its message, and undoes nothing: the week stays paid by the week credit and the other member gets theirs", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    await close(FIRST);
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    const send = email.send.bind(email);
    vi.spyOn(email, "send").mockImplementation(async (message) => (message.to === ada.member.email ? Promise.reject(failure) : send(message)));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await run();
    expect(await paidByWeekCredit(ada)).toEqual([WEEK]);
    expect(email.sent).toEqual([weekCreditReceipt(grace, TITLE)]);
    expect(logged.mock.calls.flat()).toContainEqual(expect.objectContaining({ step: "email", ...errorFields(failure) }));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
  });

  it("AC3: due is not about the card: a member with no card and no Square customer has the week paid by the week credit, and gets its receipt", async () => {
    const ada = await subscriber({ card: false, customer: false });
    await close(FIRST);
    expect(await run()).toEqual(report({ enrolled: 1 }));
    expect(email.sent).toEqual([weekCreditReceipt(ada, TITLE)]);
  });

  it("AC4: a week a week credit paid never reaches the settle: no charge, no lookup, no event; it counts in enrolled", async () => {
    await subscriber();
    await close(FIRST);
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report({ enrolled: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    expect(repo.events()).toEqual([]);
  });

  it("AC4: beside a charged week, each counts once in enrolled, and only the charged one is charged and paid by the run", async () => {
    const ada = await subscriber();
    await close(FIRST);
    // Grace starts at WEEK, paid at signup, so she holds no week credit. The run on Tuesday January 12 enrols NEXT for both.
    const grace = await subscriber({ firstWeek: WEEK });
    expect(await run(new Date("2027-01-12T12:00:00.000Z"), () => new Date("2027-01-12T12:00:30.000Z"))).toEqual(report({ weekOf: NEXT, enrolled: 2, paid: 1 }));
    expect(payments.charges.map((charge) => charge.customerId)).toEqual([grace.customerId]);
    expect(await paidByWeekCredit(ada)).toEqual([NEXT]);
  });

  it("AC5: a week whose picks sum to 0 cents, with no week credit, is enrolled paid: counted in enrolled, never charged, no event and no email", async () => {
    // A Supper Club whose only size and menu are free.
    repo = new InMemoryRepository();
    product = repo.addProduct({
      name: "Supper Club",
      cap: 50,
      firstPickupDate: FIRST,
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [
        { name: "How many people?", position: 1, options: [{ name: "A taste", priceCents: 0, position: 1 }] },
        { name: "Which menu?", position: 2, options: [{ name: "Standard", priceCents: 0, position: 1 }] },
      ],
    });
    const ada = await subscriber();
    const charge = vi.spyOn(payments, "charge");
    expect(await run()).toEqual(report({ enrolled: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(repo.events()).toEqual([]);
    expect(email.sent).toEqual([]);
    expect((await repo.listMemberWeeks(ada.signup.subscriptionId)).paid.map((row) => [row.weekOf, row.amountCents, row.weekCredit]).sort()).toEqual([
      [FIRST, 0, false],
      [WEEK, 0, false],
    ]);
  });

  it("AC7: the week upcomingRows marks Week credit before the runs is the week the run pays by the week credit, past a closed week and a skipped one", async () => {
    // Ada's week credit is granted for FIRST; January 10 is closed and January 17 skipped, so it lands on January 24.
    const ada = await subscriber();
    await close(FIRST);
    await close(WEEK);
    expect(await repo.skipWeek(ada.signup.subscriptionId, NEXT)).toBe(true);
    const weeks = upcomingWeeks(product, RUN_AT, await repo.listChangedWeeks(product.id, FIRST), FIRST);
    const predicted = upcomingRows(weeks, await repo.listMemberWeeks(ada.signup.subscriptionId), product)
      .filter((row) => row.marker === "weekCredit")
      .map((row) => row.week.weekOf);
    expect(predicted).toEqual([JAN_24]);
    // A firing after each week's cutoff in turn: January 10's, January 17's, January 24's.
    for (const at of ["2027-01-05T12:00:00.000Z", "2027-01-12T12:00:00.000Z", "2027-01-19T12:00:00.000Z"]) await run(new Date(at), () => new Date(at));
    expect(await paidByWeekCredit(ada)).toEqual(predicted);
  });
});

// Issue 135: the email a decline sends its member, right after the decline is recorded. Which email, its language and
// its values are checked against renderEmail("cardDeclined", …); the template's keys are src/email-templates.test.ts's.
// What a decline records is AC8's, above.
describe("issue 135 — AC3: the decline email", () => {
  const en = createTranslator("en");
  const es = createTranslator("es");
  const TITLE = weekTitle(en, pickupWeek(WEEK, null), "en");

  /** The decline email `who` gets, in their language, for `amount` and `week`, its link CARD_URL unless `link` is given. */
  const declinedEmail = (who: Subscriber, values: { amount: string; week: string; link?: string }) => ({
    to: who.member.email,
    memberId: who.member.id,
    ...renderEmail("cardDeclined", who.member.language, { link: CARD_URL, ...values }, SITE_URL),
  });

  it("AC3: the declined row's member gets one email in English: the subject naming the week, the body with the amount, the week, the meal still made and the account link, then the questions line, the sign-off and the footer", async () => {
    const ada = await subscriber({ choices: picks(1, 1) });
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    expect(await run()).toEqual(report({ enrolled: 1, declined: 1 }));
    expect(email.sent).toEqual([declinedEmail(ada, { amount: formatUsdWhole(8500), week: TITLE })]);
  });

  it("AC3: a member whose language is Spanish gets it in Spanish", async () => {
    const ana = await subscriber({ language: "es" });
    payments.declineCard(ana.cardId ?? "no card", "GENERIC_DECLINE");
    await run();
    const week = weekTitle(es, pickupWeek(WEEK, null), "es");
    expect(email.sent).toEqual([declinedEmail(ana, { amount: formatUsdWhole(5000), week })]);
  });

  it("AC2 (issue 341): the decline email carries its member's id and cardDeclined", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    await run();
    expect(email.sent.map(tagOf)).toEqual([{ memberId: ada.member.id, template: "cardDeclined" }]);
  });

  it("AC3: the link is the account URL the run is given, not one the run builds from the site address", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    // Issue 145, AC9: the link is the card URL the run is given, not the account URL beside it.
    const cardUrl = "https://account.example.test/elsewhere";
    await runCharges({ repo, payments, email, now: RUN_AT, clock: () => PAID_AT, siteUrl: SITE_URL, accountUrl: ACCOUNT_URL, cardUrl });
    expect(email.sent).toEqual([declinedEmail(ada, { amount: formatUsdWhole(5000), week: TITLE, link: cardUrl })]);
  });

  it("AC3: a moved week is named by its moved days", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-09", lastDay: "2027-01-10" });
    await run();
    const moved = weekTitle(en, { weekOf: WEEK, firstDay: "2027-01-09", lastDay: "2027-01-10" }, "en");
    expect(email.sent).toEqual([declinedEmail(ada, { amount: formatUsdWhole(5000), week: moved })]);
  });

  it("AC3: a failed send is logged as an email step with its errorFields, never its message, and undoes nothing: the row stays declined, card_declined stands, and the next member gets their receipt", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "INSUFFICIENT_FUNDS");
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    const send = email.send.bind(email);
    vi.spyOn(email, "send").mockImplementation(async (message) => (message.to === ada.member.email ? Promise.reject(failure) : send(message)));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await run()).toEqual(report({ enrolled: 2, paid: 1, declined: 1 }));
    expect(logged.mock.calls.flat()).toContainEqual(expect.objectContaining({ step: "email", ...errorFields(failure) }));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
    expect(repo.events()).toEqual([expect.objectContaining({ kind: "card_declined", memberId: ada.member.id })]);
    expect(await pendingIds()).toEqual([]);
    // The declined row is still there: it stands in the way of a skip.
    expect(await repo.skipWeek(ada.signup.subscriptionId, WEEK)).toBe(false);
    expect(email.sent.map((message) => message.to)).toEqual([grace.member.email]);
  });

  it("AC3: a second firing sends nothing, since the row is declined, not pending", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    await run();
    expect(await run(new Date("2027-01-06T15:00:00.000Z"))).toEqual(report());
    expect(email.sent).toEqual([declinedEmail(ada, { amount: formatUsdWhole(5000), week: TITLE })]);
  });

  it("AC3 (review): a decline whose row someone else turned declined between the listing and the decline write sends no email", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    // The race: an overlapping firing, or the member's own retry, records the decline while this run's charge is out.
    const real = payments.charge.bind(payments);
    vi.spyOn(payments, "charge").mockImplementation(async (input) => {
      await repo.recordSignupDecline(input.referenceId ?? "no reference");
      return real(input);
    });
    await run();
    expect(payments.charges.map((charge) => charge.result.outcome)).toEqual(["declined"]);
    expect(email.sent).toEqual([]);
  });
});

// Issue 196: a subscription holding a declined row for an earlier week is locked. Who is locked, and the row it gets,
// are the repository's (src/adapters/charge-run-contract.ts owns the lock's edges, a closed week's included); here the
// run's part: the report, that a locked week is never charged, and the email the firing that wrote the row sends,
// after the commit, as the week credit receipt is, checked against renderEmail("cardLocked", …). The template's keys are
// src/email-templates.test.ts's.
describe("issue 196 — a locked week", () => {
  const en = createTranslator("en");
  const es = createTranslator("es");
  /** Tuesday January 12, 07:00 in Cleveland: January 17's cutoff has passed. */
  const LOCK_AT = new Date("2027-01-12T12:00:00.000Z");
  const LOCK_ANSWERED_AT = new Date("2027-01-12T12:00:30.000Z");
  const TITLE = weekTitle(en, pickupWeek(NEXT, null), "en");

  /** A subscriber whose January 10 was declined: the firing at LOCK_AT enrols January 17, which it locks. */
  const declined = async (over: Parameters<typeof subscriber>[0] = {}): Promise<Subscriber> => {
    const who = await subscriber(over);
    await repo.addLedgerRow(who.signup.subscriptionId, WEEK, "declined", 5000);
    return who;
  };

  const runLocked = (cardUrl: string = CARD_URL): Promise<ChargeRunReport> =>
    runCharges({ repo, payments, email, now: LOCK_AT, clock: () => LOCK_ANSWERED_AT, siteUrl: SITE_URL, accountUrl: ACCOUNT_URL, cardUrl });

  /** The locked email `who` gets, in their language, for `week` (TITLE unless given), its link `link`. */
  const lockedEmail = (who: Subscriber, link: string = CARD_URL, week: string = TITLE) => ({
    to: who.member.email,
    memberId: who.member.id,
    ...renderEmail("cardLocked", who.member.language, { week, link }, SITE_URL),
  });

  it("AC1: a locked week is counted in locked and in enrolled, and never charged; another member due the week is charged as before", async () => {
    await declined();
    const grace = await subscriber();
    expect(await runLocked()).toEqual(report({ weekOf: NEXT, enrolled: 2, paid: 1, locked: 1 }));
    expect(payments.charges.map((charge) => charge.customerId)).toEqual([grace.customerId]);
    expect(repo.events()).toEqual([]);
  });

  it("AC3: the firing that writes the locked row emails its member in English: the subject and body naming the week and the account link, then the questions line, the sign-off and the footer", async () => {
    const ada = await declined();
    await runLocked();
    expect(email.sent).toEqual([lockedEmail(ada)]);
  });

  it("AC3: a member whose language is Spanish gets it in Spanish", async () => {
    const ana = await declined({ language: "es" });
    await runLocked();
    const week = weekTitle(es, pickupWeek(NEXT, null), "es");
    expect(email.sent).toEqual([lockedEmail(ana, CARD_URL, week)]);
  });

  it("AC2 (issue 341): the locked notice carries its member's id and cardLocked", async () => {
    const ada = await declined();
    await runLocked();
    expect(email.sent.map(tagOf)).toEqual([{ memberId: ada.member.id, template: "cardLocked" }]);
  });

  it("AC3: the link is the card URL the run is given, as the declined email's is", async () => {
    const ada = await declined();
    const cardUrl = "https://account.example.test/elsewhere";
    await runLocked(cardUrl);
    expect(email.sent).toEqual([lockedEmail(ada, cardUrl)]);
  });

  it("AC3: a second firing over the same state writes no second row and sends nothing", async () => {
    const ada = await declined();
    expect(await runLocked()).toEqual(report({ weekOf: NEXT, enrolled: 1, locked: 1 }));
    expect(await runLocked()).toEqual(report({ weekOf: NEXT }));
    expect(email.sent).toEqual([lockedEmail(ada)]);
  });

  it("AC3: a failed send is logged as an email step with its errorFields, never its message, and undoes nothing: the locked row and the report stand, and the other locked member gets theirs", async () => {
    const ada = await declined();
    const grace = await declined();
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    const send = email.send.bind(email);
    vi.spyOn(email, "send").mockImplementation(async (message) => (message.to === ada.member.email ? Promise.reject(failure) : send(message)));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await runLocked()).toEqual(report({ weekOf: NEXT, enrolled: 2, locked: 2 }));
    expect(logged.mock.calls.flat()).toContainEqual(expect.objectContaining({ step: "email", ...errorFields(failure) }));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
    expect(await pendingIds()).toEqual([]);
    // The locked row is still there: it stands in the way of a skip.
    expect(await repo.skipWeek(ada.signup.subscriptionId, NEXT)).toBe(false);
    expect(email.sent).toEqual([lockedEmail(grace)]);
  });
});

// Issue 174: one firing at a time. The lease's own rules — when a held lease has expired, that a release needs the
// token, one winner of a simultaneous claim — are src/adapters/run-lease-contract.ts's. Here the run's part: one held
// case, one expired case, the token it releases with, its release on a throw, when it claims and releases, and the
// clock it times the lease by.
describe("issue 174 — one firing at a time", () => {
  /** `n` minutes after `from`. */
  const minutes = (from: Date, n: number): Date => new Date(from.getTime() + n * 60_000);

  it("AC1: with no lease held, the run claims it, runs as before, and releases it when it finishes: a claim inside its lease succeeds afterwards", async () => {
    const ada = await subscriber();
    const claim = vi.spyOn(repo, "claimRunLease");
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(claim).toHaveBeenCalledTimes(1);
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
    expect(await repo.claimRunLease(CHARGE_RUN_LEASE, PAID_AT, minutes(PAID_AT, 1))).toEqual(expect.any(String));
  });

  it("AC2: with the lease held and unexpired, a firing enrols nothing, charges nothing, looks nothing up, deletes nothing, emails nobody and records no event; its report is weekOf null, every count 0, skipped true", async () => {
    // Without the lease, a firing on Tuesday January 12 would enrol Ada for January 17 and charge it, look up the
    // stranded signup, and delete Ada's row for January 10, a closed week whose pickup is over.
    const ada = await subscriber();
    await repo.addLedgerRow(ada.signup.subscriptionId, WEEK, "pending", 5000);
    await close(WEEK);
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    const at = new Date("2027-01-12T12:00:00.000Z");
    const answeredAt = new Date("2027-01-12T12:00:30.000Z");
    // Another firing claimed five minutes before and is still running.
    await repo.claimRunLease(CHARGE_RUN_LEASE, minutes(answeredAt, -5), minutes(answeredAt, 25));
    const pendingBefore = await pendingIds();
    const chargesBefore = payments.charges.length;

    const spies = {
      enrolWeek: vi.spyOn(repo, "enrolWeek"),
      listPendingCharges: vi.spyOn(repo, "listPendingCharges"),
      dropClosedWeekRow: vi.spyOn(repo, "dropClosedWeekRow"),
      withActor: vi.spyOn(repo, "withActor"),
      recordEvent: vi.spyOn(repo, "recordEvent"),
      charge: vi.spyOn(payments, "charge"),
      findPaymentByReference: vi.spyOn(payments, "findPaymentByReference"),
      send: vi.spyOn(email, "send"),
    };
    expect(await run(at, () => answeredAt)).toEqual({ weekOf: null, enrolled: 0, paid: 0, declined: 0, unknown: 0, dropped: 0, skipped: true, locked: 0 });
    expect(Object.entries(spies).filter(([, spy]) => spy.mock.calls.length > 0).map(([method]) => method)).toEqual([]);

    vi.restoreAllMocks();
    expect(await pendingIds()).toEqual(pendingBefore);
    expect(payments.charges).toHaveLength(chargesBefore);
    expect(email.sent).toEqual([]);
    expect(repo.events()).toEqual([]);
  });

  it("AC3: the lease is CHARGE_RUN_LEASE_MS, 30 minutes", () => {
    expect(CHARGE_RUN_LEASE_MS).toBe(30 * 60_000);
  });

  it("AC3: a lease claimed more than 30 minutes before the firing and never released does not stop it: the run claims and runs", async () => {
    const ada = await subscriber();
    // A firing 45 minutes ago that crashed without releasing.
    await repo.claimRunLease(CHARGE_RUN_LEASE, minutes(PAID_AT, -45), minutes(PAID_AT, -15));
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(await paidWeeks(ada)).toEqual([FIRST, WEEK]);
  });

  it("AC4: a firing that throws partway, its product lookup failing, releases the lease with the token it claimed before the error leaves runCharges", async () => {
    const failure = new Error("the product lookup failed");
    vi.spyOn(repo, "findProductByName").mockRejectedValueOnce(failure);
    const claim = vi.spyOn(repo, "claimRunLease");
    const realRelease = repo.releaseRunLease.bind(repo);
    const order: string[] = [];
    // The release takes a moment, so a release the run does not wait for lands after the error.
    const release = vi.spyOn(repo, "releaseRunLease").mockImplementation(async (name, token) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await realRelease(name, token);
      order.push("released");
    });

    await run().then(
      () => order.push("returned"),
      (error: unknown) => order.push(error === failure ? "threw the lookup's error" : `threw ${String(error)}`),
    );

    expect(order).toEqual(["released", "threw the lookup's error"]);
    const token: unknown = await claim.mock.results[0]?.value;
    expect(token).toEqual(expect.any(String));
    expect(release.mock.calls).toEqual([[CHARGE_RUN_LEASE, token]]);
    expect(await repo.claimRunLease(CHARGE_RUN_LEASE, PAID_AT, minutes(PAID_AT, 1))).toEqual(expect.any(String));
  });

  it("AC6: the run releases with the token its claim returned, once", async () => {
    await subscriber();
    const claim = vi.spyOn(repo, "claimRunLease");
    const release = vi.spyOn(repo, "releaseRunLease");
    await run();
    const token: unknown = await claim.mock.results[0]?.value;
    expect(token).toEqual(expect.any(String));
    expect(release.mock.calls).toEqual([[CHARGE_RUN_LEASE, token]]);
  });

  it("AC7: the claim resolves before the first other repository, payments or email call, the release starts after the last one ends, and neither runs inside withActor", async () => {
    await subscriber();
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);

    // Each call the run makes on what it is given, as name:start@<withActor depth> and name:end.
    const log: string[] = [];
    let depth = 0;
    const traced = <T>(name: string, call: () => T): T => {
      log.push(`${name}:start@${depth}`);
      if (name === "withActor") depth++;
      const ended = () => {
        if (name === "withActor") depth--;
        log.push(`${name}:end`);
      };
      const result = call();
      if (!(result instanceof Promise)) {
        ended();
        return result;
      }
      return result.then(
        (value: unknown) => {
          ended();
          return value;
        },
        (error: unknown) => {
          ended();
          throw error;
        },
      ) as T;
    };
    const tracedRepo = new Proxy(repo, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => traced(String(prop), () => (value as (...a: unknown[]) => unknown).apply(target, args));
      },
    });
    const watch = <T extends object>(target: T, method: keyof T & string) => {
      const real = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
      vi.spyOn(target, method as never).mockImplementation(((...args: unknown[]) => traced(method, () => real(...args))) as never);
    };
    watch(payments, "charge");
    watch(payments, "findPaymentByReference");
    watch(email, "send");

    await runCharges({ repo: tracedRepo, payments, email, now: RUN_AT, clock: () => PAID_AT, siteUrl: SITE_URL, accountUrl: ACCOUNT_URL, cardUrl: CARD_URL });

    expect(log.slice(0, 2)).toEqual(["claimRunLease:start@0", "claimRunLease:end"]);
    expect(log.slice(-2)).toEqual(["releaseRunLease:start@0", "releaseRunLease:end"]);
    const between = log.slice(2, -2);
    expect(between.filter((entry) => entry.startsWith("claimRunLease") || entry.startsWith("releaseRunLease"))).toEqual([]);
    expect(between).toEqual(expect.arrayContaining(["withActor:start@0", "charge:start@0", "findPaymentByReference:start@0", "send:start@0"]));
  });

  it("AC8: the lease is timed by the firing's clock, read once, not by its start: claimed with (CHARGE_RUN_LEASE, clock(), clock() + CHARGE_RUN_LEASE_MS)", async () => {
    const claim = vi.spyOn(repo, "claimRunLease");
    // Each reading a second after the last, and none of them RUN_AT.
    let readings = 0;
    await run(RUN_AT, () => new Date(PAID_AT.getTime() + 1000 * readings++));
    expect(claim.mock.calls).toEqual([[CHARGE_RUN_LEASE, PAID_AT, new Date(PAID_AT.getTime() + CHARGE_RUN_LEASE_MS)]]);
  });
});

// Issue 194: a comped subscription's week is written paid at 0 cents by enrolWeek, whose rule is the repository's
// (src/adapters/charge-run-contract.ts owns the comp's edges, a week credit before it included). Here the run's part: no
// charge and no email for a comp, and a week credit's receipt still sent when the comp's week is paid by one. Each comp
// has a card, so only the comp keeps its week from the charge.
describe("issue 194 — a comped subscription", () => {
  const TITLE = weekTitle(createTranslator("en"), pickupWeek(WEEK, null), "en");

  it("AC2: a comped subscription's week is not charged and gets no email from the run; a subscription not comped is charged and gets its receipt", async () => {
    const ada = await subscriber();
    const grace = await subscriber();
    repo.markComped(ada.signup.subscriptionId);
    await run();
    expect(payments.charges.map((charge) => charge.customerId)).toEqual([grace.customerId]);
    expect(email.sent.map((message) => message.to)).toEqual([grace.member.email]);
  });

  it("AC4: a comped subscription holding an unspent week credit gets the week credit receipt for the week it pays, and is not charged", async () => {
    const ada = await subscriber();
    await close(FIRST);
    repo.markComped(ada.signup.subscriptionId);
    await run();
    expect(payments.charges).toEqual([]);
    expect(email.sent).toEqual([{ to: ada.member.email, memberId: ada.member.id, ...renderEmail("weekCreditReceipt", ada.member.language, { week: TITLE }, SITE_URL) }]);
  });
});

// Issue 254: the run's own rules for a row whose charge is out and for a row with neither card nor charge out. Which rows are
// listed, and which charge an abandon ends, is the repository's (src/adapters/charge-run-contract.ts); what settling a found
// payment saves, confirms and records is settlePaid's (src/ledger-charge.test.ts), and here takes one case each way.
describe("issue 254 — a charge out, and no card", () => {
  const en = createTranslator("en");
  const TITLE = weekTitle(en, pickupWeek(WEEK, null), "en");
  const FAR = "2027-03-07";

  const refused = (): PaymentsError => new PaymentsError({ status: 402, category: "PAYMENT_METHOD_ERROR", code: "CVV_FAILURE", detail: SQUARE_TEXT });

  /** The id of the card on file, as the run would charge it; null when there is none. */
  const cardOnFile = async (who: Subscriber): Promise<string | null | undefined> => {
    const ledgerId = await repo.addLedgerRow(who.signup.subscriptionId, FAR, "pending", 5000);
    return (await repo.listPendingCharges(product.id)).find((row) => row.ledgerId === ledgerId)?.cardId;
  };

  /** When a card update's charge was sent: an hour before the run. */
  const CLAIMED_AT = new Date(RUN_AT.getTime() - 60 * 60_000);

  /** A card update's row: WEEK declined, then claimed at `sentAt`, its charge out; it stays declined. */
  const claimed = async (sentAt: Date = CLAIMED_AT) => {
    const ada = await subscriber();
    const ledgerId = await repo.addLedgerRow(ada.signup.subscriptionId, WEEK, "declined", 5000);
    const sourceId = "cnon:card-update";
    await repo.claimCardUpdate(ada.signup.subscriptionId, sentAt);
    return { ada, ledgerId, sourceId };
  };

  /** Square took the claimed row's charge, and its answer was lost. The payment's id. */
  const squareTookClaimed = async ({ ada, ledgerId, sourceId }: Awaited<ReturnType<typeof claimed>>): Promise<string | undefined> => {
    const row = await repo.findPendingCharge(ada.signup.subscriptionId);
    if (!row) throw new Error("the claimed row is gone");
    const result = await payments.charge({ customerId: ada.customerId, sourceId, amountCents: 5000, idempotencyKey: `${ledgerId}:2`, referenceId: ledgerId, customerInitiated: true, ...sentFor(row) });
    return result.outcome === "paid" ? result.paymentId : undefined;
  };

  const noCardEmail = (who: Subscriber) => ({
    to: who.member.email,
    memberId: who.member.id,
    ...renderEmail("cardDeclined", who.member.language, { week: TITLE, amount: formatUsdWhole(5000), link: CARD_URL }, SITE_URL),
  });

  it("AC15: an active subscription with no card on file: its row is declined with NO_CARD under the charge run, the decline email goes to the member, and Square is not called", async () => {
    const ada = await subscriber({ card: false });
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report({ enrolled: 1, declined: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    const [row] = await repo.listDeclinedCharges(ada.signup.subscriptionId);
    expect(row).toMatchObject({ pickupDate: WEEK, attempt: 1 });
    expect(repo.events()).toEqual([{ kind: "card_declined", memberId: ada.member.id, detail: { ledgerId: row?.ledgerId, code: "NO_CARD" }, actor: CHARGE_RUN }]);
    expect(email.sent).toEqual([noCardEmail(ada)]);
  });

  it("AC15: a NO_CARD decline that another write made first counts as declined and emails nobody", async () => {
    await subscriber({ card: false });
    vi.spyOn(repo, "recordSignupDecline").mockResolvedValueOnce(false);
    expect(await run()).toEqual(report({ enrolled: 1, declined: 1 }));
    expect(email.sent).toEqual([]);
  });

  it("AC15: a closed week's row with no card is looked up and left, never declined", async () => {
    const ada = await subscriber({ card: false });
    const ledgerId = await repo.addLedgerRow(ada.signup.subscriptionId, WEEK, "pending", 5000);
    await close(WEEK);
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report());
    expect(find.mock.calls).toEqual([[{ referenceId: ledgerId, since: ada.signup.createdAt }]]);
    expect(await pendingIds()).toEqual([ledgerId]);
    expect(await repo.listDeclinedCharges(ada.signup.subscriptionId)).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("AC16: a charge on the card on file saves no card from its payment", async () => {
    await subscriber();
    const save = vi.spyOn(payments, "saveCard");
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    expect(save).not.toHaveBeenCalled();
    expect(payments.charges.map((charge) => charge.customerInitiated)).toEqual([false]);
  });

  it("AC19: a stranded signup's payment found saves the card from it: active with the card on file, nothing charged", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    const charge = vi.spyOn(payments, "charge");
    const save = vi.spyOn(payments, "saveCard");
    expect(await run()).toEqual(report({ paid: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(save.mock.calls.map(([input]) => [input.customerId, input.sourceId])).toEqual([[stranded.customerId, payments.charges[0]?.result.paymentId]]);
    const [card] = payments.cards;
    expect(card).toBeDefined();
    expect(await cardOnFile(stranded)).toBe(card?.id);
  });

  it("AC19: a stranded signup's payment found whose card cannot be saved: active with no card, card_not_saved under the charge run, and the signup confirmation sent", async () => {
    const stranded = await subscriber({ paid: false });
    await squareTookSignup(stranded);
    vi.spyOn(payments, "saveCard").mockRejectedValueOnce(refused());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await run()).toEqual(report({ paid: 1 }));
    const paymentId = payments.charges[0]?.result.paymentId;
    expect(repo.events()).toEqual([
      { kind: "card_not_saved", memberId: stranded.member.id, detail: { ledgerId: stranded.signup.ledgerId, paymentId, code: "CVV_FAILURE" }, actor: CHARGE_RUN },
    ]);
    expect(await repo.findActiveSubscription(stranded.member.id, product.id)).toEqual({ id: stranded.signup.subscriptionId });
    expect(await cardOnFile(stranded)).toBeNull();
    const confirmation = await repo.findSignupConfirmation(stranded.member.id, product.id);
    const expected = new FakeEmail();
    if (confirmation) await deliverSignupConfirmation(expected, stranded.member, confirmation, ACCOUNT_URL, SITE_URL);
    expect(email.sent).toEqual(expected.sent);
  });

  it("AC19: a card update's row with its charge out, none found: Square is asked and nothing charged, the row stays declined with its charge out, no event and no email", async () => {
    const { ada, ledgerId } = await claimed();
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run()).toEqual(report());
    expect(find.mock.calls).toEqual([[{ referenceId: ledgerId, since: ada.signup.createdAt }]]);
    expect(charge).not.toHaveBeenCalled();
    expect((await repo.listPendingCharges(product.id)).map((row) => [row.ledgerId, row.attempt, row.chargeSentAt])).toEqual([[ledgerId, 2, CLAIMED_AT]]);
    expect((await repo.listDeclinedCharges(ada.signup.subscriptionId)).map((row) => [row.ledgerId, row.attempt])).toEqual([[ledgerId, 2]]);
    expect(repo.events()).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("AC19: a card update's row whose payment is found: the row paid, the card saved from the payment replaces the card on file, and the receipt goes to the member", async () => {
    const out = await claimed();
    const paymentId = await squareTookClaimed(out);
    const charge = vi.spyOn(payments, "charge");
    const save = vi.spyOn(payments, "saveCard");
    expect(await run()).toEqual(report({ paid: 1 }));
    expect(charge).not.toHaveBeenCalled();
    expect(save.mock.calls.map(([input]) => input.sourceId)).toEqual([paymentId]);
    expect(await paidWeeks(out.ada)).toEqual([FIRST, WEEK]);
    expect(email.sent).toEqual([
      {
        to: out.ada.member.email,
        memberId: out.ada.member.id,
        ...renderEmail("receipt", "en", { amount: formatUsdWhole(5000), date: formatPickupDate("2027-01-05", "en"), week: TITLE }, SITE_URL),
      },
    ]);
    expect(await cardOnFile(out.ada)).toBe(payments.cards.at(-1)?.id);
    expect(payments.cards).toHaveLength(2);
  });

  it("AC19: a card update's row whose payment is found and whose card cannot be saved: the row paid, the declined card off file, card_not_saved under the charge run, and the receipt sent", async () => {
    const out = await claimed();
    const paymentId = await squareTookClaimed(out);
    vi.spyOn(payments, "saveCard").mockRejectedValueOnce(refused());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await run()).toEqual(report({ paid: 1 }));
    expect(repo.events()).toEqual([
      { kind: "card_not_saved", memberId: out.ada.member.id, detail: { ledgerId: out.ledgerId, paymentId, code: "CVV_FAILURE" }, actor: CHARGE_RUN },
    ]);
    expect(await paidWeeks(out.ada)).toEqual([FIRST, WEEK]);
    expect(email.sent.map((message) => message.to)).toEqual([out.ada.member.email]);
    expect(await cardOnFile(out.ada)).toBeNull();
  });

  it("AC19: a closed week's card update row, none found, is never dropped: once the week's pickup is over Square is asked, and the row stays declined with its charge out, uncharged, no event and no email", async () => {
    const { ada, ledgerId } = await claimed();
    await close(WEEK);
    // So January 17, whose cutoff has passed by now, writes no locked row.
    expect(await repo.skipWeek(ada.signup.subscriptionId, NEXT)).toBe(true);
    const charge = vi.spyOn(payments, "charge");
    const find = vi.spyOn(payments, "findPaymentByReference");
    expect(await run(new Date("2027-01-12T12:00:00.000Z"))).toEqual(report({ weekOf: NEXT }));
    expect(find.mock.calls).toEqual([[{ referenceId: ledgerId, since: ada.signup.createdAt }]]);
    expect(charge).not.toHaveBeenCalled();
    expect((await repo.listPendingCharges(product.id)).map((row) => [row.ledgerId, row.chargeSentAt])).toEqual([[ledgerId, CLAIMED_AT]]);
    expect((await repo.listDeclinedCharges(ada.signup.subscriptionId)).map((row) => [row.ledgerId, row.attempt])).toEqual([[ledgerId, 2]]);
    expect(repo.events()).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("AC5: the run's decline names the attempt it charged", async () => {
    const ada = await subscriber();
    payments.declineCard(ada.cardId ?? "no card", "GENERIC_DECLINE");
    const decline = vi.spyOn(repo, "recordSignupDecline");
    expect(await run()).toEqual(report({ enrolled: 1, declined: 1 }));
    const [row] = await repo.listDeclinedCharges(ada.signup.subscriptionId);
    expect(decline.mock.calls).toEqual([[row?.ledgerId, 1]]);
  });

  describe("AC19 — a cancelled subscription's charge out, none found", () => {
    const TEN_MINUTES = 10 * 60_000;
    const before = (ms: number): Date => new Date(RUN_AT.getTime() - ms);

    /** A card update's charge out since `sentAt`, and its subscription cancelled after the week's cutoff. */
    const cancelledOut = async (sentAt: Date) => {
      const out = await claimed(sentAt);
      expect(await repo.cancelSubscription(out.ada.signup.subscriptionId, RUN_AT)).toBe(true);
      return out;
    };
    /** The run at RUN_AT on a clock that reads it too, so the lookup starts then. */
    const runNow = (clock: () => Date = () => RUN_AT) => run(RUN_AT, clock);
    const declinedRows = async (who: Subscriber) => (await repo.listDeclinedCharges(who.signup.subscriptionId)).map((row) => [row.ledgerId, row.attempt]);
    const outRows = async () => (await repo.listPendingCharges(product.id)).map((row) => [row.ledgerId, row.chargeSentAt]);

    it("AC19: sent ten minutes before the lookup started: its charge is ended, the row declined at its attempt with no charge out, as the charge run; nothing charged, no event and no email", async () => {
      const { ada, ledgerId } = await cancelledOut(before(TEN_MINUTES));
      const charge = vi.spyOn(payments, "charge");
      const withActor = vi.spyOn(repo, "withActor");
      expect(await runNow()).toMatchObject({ paid: 0, unknown: 0, dropped: 0 });
      expect(await outRows()).toEqual([]);
      expect(await declinedRows(ada)).toEqual([[ledgerId, 2]]);
      expect(withActor.mock.calls.map(([who]) => who)).toEqual(withActor.mock.calls.map(() => CHARGE_RUN));
      expect(charge).not.toHaveBeenCalled();
      expect(repo.events()).toEqual([]);
      expect(email.sent).toEqual([]);
    });

    it("AC19: sent a millisecond under ten minutes before, it is left as it is", async () => {
      const sentAt = before(TEN_MINUTES - 1);
      const { ada, ledgerId } = await cancelledOut(sentAt);
      const find = vi.spyOn(payments, "findPaymentByReference");
      await runNow();
      expect(find).toHaveBeenCalledTimes(1);
      expect(await outRows()).toEqual([[ledgerId, sentAt]]);
      expect(await declinedRows(ada)).toEqual([[ledgerId, 2]]);
      expect(repo.events()).toEqual([]);
    });

    it("AC19: a lookup started under ten minutes after that answers past them leaves it as it is", async () => {
      const sentAt = before(TEN_MINUTES - 1);
      const { ledgerId } = await cancelledOut(sentAt);
      const real = payments.findPaymentByReference.bind(payments);
      let back = false;
      vi.spyOn(payments, "findPaymentByReference").mockImplementation(async (input) => {
        const found = await real(input);
        back = true;
        return found;
      });
      await runNow(() => (back ? PAID_AT : RUN_AT));
      expect(back).toBe(true);
      expect(await outRows()).toEqual([[ledgerId, sentAt]]);
    });

    it("AC19: a charge taken over while the run looked is not ended: only the one it listed is", async () => {
      const { ledgerId } = await cancelledOut(before(TEN_MINUTES));
      const real = payments.findPaymentByReference.bind(payments);
      const taken = before(1000);
      vi.spyOn(payments, "findPaymentByReference").mockImplementation(async (input) => {
        const found = await real(input);
        expect(await repo.markChargeSent(ledgerId, 2, before(TEN_MINUTES), taken)).toEqual(taken);
        return found;
      });
      await runNow();
      expect(await outRows()).toEqual([[ledgerId, taken]]);
    });

    it("AC19: a payment found is confirmed, as any other's: the week paid, no charge out", async () => {
      const out = await cancelledOut(before(TEN_MINUTES));
      await squareTookClaimed(out);
      expect(await runNow()).toMatchObject({ paid: 1 });
      expect(await paidWeeks(out.ada)).toEqual([FIRST, WEEK]);
      expect(await outRows()).toEqual([]);
    });
  });
});

// Issue 297: the run's charge reaches Square as an order whose line names the product, the picks and the week. The
// line's parts are chargeLine's (src/ledger-charge.test.ts), and the row's picks the repository's
// (src/adapters/charge-run-contract.ts): here the charge the fake records carries them.
describe("AC3 (issue 297) — the run's charge names what it pays for", () => {
  it("AC3: a week's charge carries the line chargeLine gives its row, the picks in effect for that week, and the key orderKey gives for it", async () => {
    const ada = await subscriber();
    expect(await repo.switchPicks(ada.signup.subscriptionId, picks(1, 1), WEEK, 8500)).toBe("switched");
    expect(await run()).toEqual(report({ enrolled: 1, paid: 1 }));
    const [charge] = payments.charges;
    const row = {
      ledgerId: charge?.referenceId ?? "no charge",
      amountCents: 8500,
      pickupDate: WEEK,
      options: [
        { typeName: "How many people?", optionName: "3–4 people" },
        { typeName: "Which menu?", optionName: "Vegan" },
      ],
    };
    const line = chargeLine("Supper Club", row);
    expect(payments.charges).toMatchObject([{ amountCents: 8500, line, orderKey: orderKey(row, line) }]);
  });
});

// Issue 316: the employee discount through the run. What enrolWeek writes for each kind of subscription, the mark as it
// stands at enrolment and the rows the discount leaves alone are the repository's (src/adapters/charge-run-contract.ts);
// who is an employee and the arithmetic are src/employee-discount.test.ts's. Here the run reads the setting once and
// passes it, an employee and a member each take one case through it, a row already on the ledger is charged its amount,
// and a stranded signup's confirmation carries the discounted weekly amount.
describe("issue 316 — the employee discount", () => {
  const discountAt = (percent: number) => repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, String(percent));
  const mark = async (who: Subscriber): Promise<Member> => {
    const marked = await repo.setEmployee(who.member.id, true);
    if (!marked) throw new Error("the member just saved is gone");
    return marked;
  };
  /** A subscriber whose member is an admin: the member subscriber() saves next is made first, with the admin role. */
  const adminSubscriber = async (): Promise<Subscriber> => {
    await repo.createMember({ email: `member-${members + 1}@example.com`, role: "admin" });
    return subscriber();
  };
  const chargedTo = (who: Subscriber): number[] => payments.charges.filter((charge) => charge.customerId === who.customerId).map((charge) => charge.amountCents);
  const weekPaidAt = async (who: Subscriber): Promise<number | undefined> =>
    (await repo.listMemberWeeks(who.signup.subscriptionId)).paid.find((row) => row.weekOf === WEEK)?.amountCents;

  it("AC4: with the setting at 10, a marked member and an unmarked admin are charged their picks less 10 percent, an unmarked member the sum, and each charge is its row's amount", async () => {
    discountAt(10);
    const ada = await subscriber();
    await mark(ada);
    const grace = await adminSubscriber();
    const bob = await subscriber();
    expect(await run()).toEqual(report({ enrolled: 3, paid: 3 }));
    expect([chargedTo(ada), chargedTo(grace), chargedTo(bob)]).toEqual([[4500], [4500], [5000]]);
    expect([await weekPaidAt(ada), await weekPaidAt(grace), await weekPaidAt(bob)]).toEqual([4500, 4500, 5000]);
  });

  it("AC4: the percent is the setting's, read at the firing: at 15 a marked member's week is charged 4250", async () => {
    discountAt(15);
    const ada = await subscriber();
    await mark(ada);
    await run();
    expect(chargedTo(ada)).toEqual([4250]);
  });

  it("AC4: one firing reads the setting once, however many employees and members are due", async () => {
    discountAt(10);
    await mark(await subscriber());
    await adminSubscriber();
    await subscriber();
    const read = vi.spyOn(repo, "readSetting");
    await run();
    expect(read.mock.calls.filter(([key]) => key === EMPLOYEE_DISCOUNT_PERCENT_KEY)).toHaveLength(1);
  });

  it("AC6: a row on the ledger before the mark was set is charged its own amount, 5000", async () => {
    discountAt(10);
    const ada = await subscriber();
    await repo.addLedgerRow(ada.signup.subscriptionId, WEEK, "pending", 5000);
    await mark(ada);
    await run();
    expect(chargedTo(ada)).toEqual([5000]);
    expect(await weekPaidAt(ada)).toBe(5000);
  });

  it("AC10: a stranded employee signup the run confirms gets the signup confirmation carrying the amount charged and the discounted weekly amount", async () => {
    discountAt(10);
    const saved = await repo.saveAccount({ email: "stranded@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
    const member = await repo.setEmployee(saved.id, true);
    if (!member) throw new Error("the member just saved is gone");
    const customerId = payments.addCustomer({ email: member.email, createdAt: SIGNED_UP_AT, updatedAt: SIGNED_UP_AT }).id;
    await repo.setMemberSquareCustomer(member.id, customerId);
    // As signUp leaves an employee's signup: the first charge discounted, the weekly amount the full price.
    const signup = await repo.savePendingSignup({
      memberId: member.id,
      productId: product.id,
      choices: picks(),
      firstChargeCents: 4500,
      weeklyCents: 5000,
      pickupDate: FIRST,
      consentText: "I agree to a weekly charge until I cancel.",
      consentAt: SIGNED_UP_AT,
    });
    await repo.startSignupCharge(signup.subscriptionId, SIGNED_UP_AT);
    await squareTookSignup({ member, customerId, cardId: null, sourceId: "cnon:card-stranded", signup });
    await run();
    const stored = await repo.findSignupConfirmation(member.id, product.id);
    expect(stored).toMatchObject({ firstChargeCents: 4500, weeklyCents: 5000 });
    const expected = new FakeEmail();
    if (stored) await deliverSignupConfirmation(expected, member, { ...stored, weeklyCents: 4500 }, ACCOUNT_URL, SITE_URL);
    expect(email.sent).toEqual(expected.sent);
  });
});
