// Issue 155: the rules of a member's Upcoming weeks (AC3–AC5) and History (AC6, AC7), on weeks given as the
// calendar lists them. Which weeks are listed, and the cut between the two lists, is upcomingWeeks' and pastWeeks'
// (src/pickup-week.test.ts); what each row says on screen is each page's test. Only `weekOf` and `closedAt` decide a
// row here, and the product's cutoff a Coming week's charge date; the rest of each week is carried along.
import { describe, expect, it } from "vitest";
import { historyRows, lastPickup, lockedWeek, upcomingRows, type HistoryRow, type UpcomingRow } from "./account-weeks.js";
import { pickupWeek, type AdminWeek } from "./pickup-week.js";
import type { MemberSubscription, MemberWeeks } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";

const PRODUCT: ProductWithOptions = {
  id: "product",
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [],
};

/** A listed week: an ordinary Sunday and Monday, open unless closed. */
const week = (weekOf: string, { closed = false } = {}): AdminWeek => {
  const closedAt = closed ? new Date("2027-01-20T15:00:00.000Z") : null;
  return { ...pickupWeek(PRODUCT, weekOf, null), cutoff: new Date(`${weekOf}T05:00:00.000Z`), closedAt, note: null, moved: false, ordinary: pickupWeek(PRODUCT, weekOf, null), cutoffPassed: false, canReopen: closed };
};

const sundays = (first: string, count: number, step = 7): string[] =>
  Array.from({ length: count }, (_, i) => new Date(Date.parse(`${first}T00:00:00Z`) + i * step * 86_400_000).toISOString().slice(0, 10));

const FEB_7 = "2027-02-07";
const FEB_14 = "2027-02-14";
const FEB_21 = "2027-02-21";
const FEB_28 = "2027-02-28";
const MAR_7 = "2027-03-07";

/** A member's ledger: the weeks paid, at 4500 each unless given, and the weeks their unspent week credits were granted for. */
const member = (paid: (string | [string, number])[], weekCredits: string[] = []): MemberWeeks => ({
  paid: paid.map((row) =>
    typeof row === "string" ? { weekOf: row, amountCents: 4500, weekCredit: false, options: [] } : { weekOf: row[0], amountCents: row[1], weekCredit: false, options: [] },
  ),
  weekCredits: weekCredits.map((grantedForWeek) => ({ grantedForWeek })),
  skipped: [],
  locked: [],
  declined: [],
});

/** Issue 150: the same ledger with `weeks` paid by a week credit, at 0 cents. */
const creditPaid = (ledger: MemberWeeks, weeks: string[]): MemberWeeks => ({
  ...ledger,
  paid: [...ledger.paid, ...weeks.map((weekOf) => ({ weekOf, amountCents: 0, weekCredit: true, options: [] }))],
});

/** Issue 137: the same ledger with skipped rows for `skipped`. */
const skipping = (ledger: MemberWeeks, skipped: string[]): MemberWeeks => ({ ...ledger, skipped });

/** Issue 137: a listed week whose cutoff has passed. */
const pastCutoff = (listed: AdminWeek): AdminWeek => ({ ...listed, cutoffPassed: true });

const markers = (rows: UpcomingRow[]) => rows.map((row) => [row.week.weekOf, row.marker]);
const rowOf = <Row extends { week: AdminWeek }>(rows: Row[], weekOf: string): Row | undefined => rows.find((row) => row.week.weekOf === weekOf);

describe("AC3 (issue 155) — upcomingRows: one marker a week", () => {
  it("AC3: one row per listed week, in the order given, each carrying its week", () => {
    const weeks = sundays(FEB_7, 12).map((weekOf) => week(weekOf));
    expect(upcomingRows(weeks, member([]), PRODUCT).map((row) => row.week)).toEqual(weeks);
  });

  it("AC3: an open week with no paid row is Coming, charged at the end of its cutoff Monday: February 1 for February 7", () => {
    expect(upcomingRows([week(FEB_7)], member([]), PRODUCT)).toEqual([
      { week: week(FEB_7), marker: "coming", closedPaid: false, weekCreditUsed: false, chargeDate: "2027-02-01", action: "skip", picksWeek: FEB_7 },
    ]);
  });

  it("AC3: the charge date is the product's cutoff weekday, not a Monday in the code: Friday, February 5", () => {
    const friday = { ...PRODUCT, cutoffWeekday: 5, cutoffTime: "18:00:00" };
    expect(upcomingRows([week(FEB_7)], member([]), friday)[0]?.chargeDate).toBe("2027-02-05");
  });

  it("AC3: an open week with a paid row is Paid, with no charge date", () => {
    expect(upcomingRows([week(FEB_7)], member([FEB_7]), PRODUCT)).toEqual([{ week: week(FEB_7), marker: "paid", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_7 }]);
  });

  it("AC3: a closed week is Closed whether or not it was paid, with no charge date", () => {
    const rows = upcomingRows([week(FEB_7, { closed: true }), week(FEB_14, { closed: true })], member([FEB_7]), PRODUCT);
    expect(rows.map((row) => [row.marker, row.chargeDate])).toEqual([
      ["closed", null],
      ["closed", null],
    ]);
  });

  it("AC3: another week's paid row does not make a week Paid", () => {
    expect(markers(upcomingRows([week(FEB_7), week(FEB_14)], member([FEB_14]), PRODUCT))).toEqual([
      [FEB_7, "coming"],
      [FEB_14, "paid"],
    ]);
  });
});

describe("AC4 (issue 155) — upcomingRows: a closed week that was paid", () => {
  it("AC4: closedPaid is true for a closed week with a paid row, and false for a closed week with none and for an open paid week", () => {
    const rows = upcomingRows([week(FEB_7, { closed: true }), week(FEB_14, { closed: true }), week(FEB_21)], member([FEB_7, FEB_21]), PRODUCT);
    expect(rows.map((row) => [row.week.weekOf, row.marker, row.closedPaid])).toEqual([
      [FEB_7, "closed", true],
      [FEB_14, "closed", false],
      [FEB_21, "paid", false],
    ]);
  });
});

describe("AC5 (issue 155) — upcomingRows: where a week credit lands", () => {
  it("AC5: it sits on the first listed week after the one it was granted for that is open and not paid, made and not charged", () => {
    const weeks = [week(FEB_7), week(FEB_14, { closed: true }), week(FEB_21), week(FEB_28, { closed: true }), week(MAR_7), week("2027-03-14")];
    const rows = upcomingRows(weeks, member([FEB_7, FEB_14, FEB_21], [FEB_14]), PRODUCT);
    expect(markers(rows)).toEqual([
      [FEB_7, "paid"],
      [FEB_14, "closed"],
      [FEB_21, "paid"],
      [FEB_28, "closed"],
      [MAR_7, "weekCredit"],
      ["2027-03-14", "coming"],
    ]);
    expect(rowOf(rows, MAR_7)).toMatchObject({ closedPaid: false, chargeDate: null });
  });

  it("AC5: it never sits on a week before the one it was granted for, though that week is open and not paid", () => {
    const rows = upcomingRows([week(FEB_7), week(FEB_14, { closed: true }), week(FEB_21)], member([FEB_14], [FEB_14]), PRODUCT);
    expect(markers(rows)).toEqual([
      [FEB_7, "coming"],
      [FEB_14, "closed"],
      [FEB_21, "weekCredit"],
    ]);
  });

  it("AC5: two week credits land on two weeks, in date order: a week carrying one is passed over by the next", () => {
    const weeks = [week(FEB_7), week(FEB_14), week(FEB_21)];
    expect(markers(upcomingRows(weeks, member([], ["2027-01-24", "2027-01-31"]), PRODUCT))).toEqual([
      [FEB_7, "weekCredit"],
      [FEB_14, "weekCredit"],
      [FEB_21, "coming"],
    ]);
  });

  it("AC5: a week credit for which no listed week qualifies shows on none", () => {
    const weeks = [week(FEB_7), week(FEB_14), week(FEB_21, { closed: true }), week(FEB_28)];
    const rows = upcomingRows(weeks, member([FEB_28, FEB_21], [FEB_21]), PRODUCT);
    expect(markers(rows)).toEqual([
      [FEB_7, "coming"],
      [FEB_14, "coming"],
      [FEB_21, "closed"],
      [FEB_28, "paid"],
    ]);
  });
});

describe("AC6 (issue 155) — historyRows: which past weeks are listed", () => {
  it("AC6: a past week with a paid ledger row or closed is listed, in the order given; one with neither is left out", () => {
    const weeks = [week("2027-01-31"), week("2027-01-24"), week("2027-01-17", { closed: true }), week("2027-01-10")];
    expect(historyRows(weeks, member(["2027-01-24"]), "2027-01-03").map((row) => row.week)).toEqual([week("2027-01-24"), week("2027-01-17", { closed: true })]);
  });
});

describe("AC7 (issue 155) — historyRows: each row's marker, amount and line", () => {
  const JAN_3 = "2027-01-03";
  const only = (weeks: AdminWeek[], ledger: MemberWeeks): HistoryRow | undefined => historyRows(weeks, ledger, JAN_3)[0];

  it("AC7: the subscription's first week, paid, is Paid at signup, at the amount charged", () => {
    expect(only([week(JAN_3)], member([[JAN_3, 4500]]))).toEqual({ week: week(JAN_3), marker: "paid", amountCents: 4500, line: "signup" });
  });

  it("AC7: a later paid week is Paid, at the ledger's amount", () => {
    expect(only([week("2027-01-10")], member([JAN_3, ["2027-01-10", 5000]]))).toEqual({ week: week("2027-01-10"), marker: "paid", amountCents: 5000, line: "paid" });
  });

  it("AC7: a closed week with no charge is No meal, Closed, at 0", () => {
    const closed = week("2027-01-17", { closed: true });
    expect(only([closed], member([JAN_3]))).toEqual({ week: closed, marker: "noMeal", amountCents: 0, line: "closed" });
  });

  it("AC7: a week closed after it was paid is No meal, with the closed-after-paid line and the amount charged", () => {
    const closed = week("2027-01-24", { closed: true });
    expect(only([closed], member([JAN_3, ["2027-01-24", 5000]]))).toEqual({ week: closed, marker: "noMeal", amountCents: 5000, line: "closedPaid" });
  });

  it("AC7: the subscription's first week closed after it was paid takes the closed-after-paid line, not Paid at signup", () => {
    const closed = week(JAN_3, { closed: true });
    expect(only([closed], member([[JAN_3, 4500]]))).toMatchObject({ marker: "noMeal", amountCents: 4500, line: "closedPaid" });
  });
});

// Issue 137: Skip and Unskip. Each row's `action` is the one rule the page draws its button from and the server
// actions check a request against, so its edges are tested here and nowhere else.
const actions = (rows: UpcomingRow[]) => rows.map((row) => [row.week.weekOf, row.marker, row.action]);

describe("AC1 (issue 137) — upcomingRows: a skipped week", () => {
  it("AC1: an open week with a skipped row is Skipped, with no charge date, and its button is Unskip", () => {
    expect(upcomingRows([week(FEB_7)], skipping(member([]), [FEB_7]), PRODUCT)).toEqual([
      { week: week(FEB_7), marker: "skipped", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: "unskip", picksWeek: FEB_7 },
    ]);
  });
});

describe("AC6 (issue 137) — upcomingRows: each week's button", () => {
  it("AC6: Coming and Week credit weeks have Skip, a Skipped week has Unskip, Paid and Closed weeks have none", () => {
    const weeks = [week(FEB_7, { closed: true }), week(FEB_14), week(FEB_21), week(FEB_28), week(MAR_7)];
    const ledger = skipping(member([FEB_7, FEB_14], [FEB_7]), [FEB_28]);
    expect(actions(upcomingRows(weeks, ledger, PRODUCT))).toEqual([
      [FEB_7, "closed", null],
      [FEB_14, "paid", null],
      [FEB_21, "weekCredit", "skip"],
      [FEB_28, "skipped", "unskip"],
      [MAR_7, "coming", "skip"],
    ]);
  });

  it("AC6: a closed week with a skipped row is Closed, with no button: closed wins; reopened, it is Skipped again", () => {
    const ledger = skipping(member([]), [FEB_7]);
    expect(actions(upcomingRows([week(FEB_7, { closed: true })], ledger, PRODUCT))).toEqual([[FEB_7, "closed", null]]);
    expect(actions(upcomingRows([week(FEB_7)], ledger, PRODUCT))).toEqual([[FEB_7, "skipped", "unskip"]]);
  });

  it("AC6: once a week's cutoff has passed it has no button, whatever its marker", () => {
    const weeks = [pastCutoff(week(FEB_7)), pastCutoff(week(FEB_14)), pastCutoff(week(FEB_21))];
    const ledger = skipping(member([], ["2027-01-31"]), [FEB_14]);
    expect(actions(upcomingRows(weeks, ledger, PRODUCT))).toEqual([
      [FEB_7, "weekCredit", null],
      [FEB_14, "skipped", null],
      [FEB_21, "coming", null],
    ]);
  });
});

describe("AC5 (issue 137) — upcomingRows: a skipped week takes no week credit", () => {
  it("AC5: the week credit passes over a skipped week to the next that is open, unpaid and unskipped; unskipped, it is back", () => {
    const weeks = [week(FEB_7, { closed: true }), week(FEB_14), week(FEB_21)];
    const ledger = member([FEB_7], [FEB_7]);
    expect(markers(upcomingRows(weeks, skipping(ledger, [FEB_14]), PRODUCT))).toEqual([
      [FEB_7, "closed"],
      [FEB_14, "skipped"],
      [FEB_21, "weekCredit"],
    ]);
    expect(markers(upcomingRows(weeks, ledger, PRODUCT))).toEqual([
      [FEB_7, "closed"],
      [FEB_14, "weekCredit"],
      [FEB_21, "coming"],
    ]);
  });
});

describe("AC7 (issue 137) — historyRows: a skipped week", () => {
  const JAN_3 = "2027-01-03";
  const JAN_17 = "2027-01-17";

  it("AC7: a past week with a skipped row is listed as Skipped, at 0, with the skipped line", () => {
    expect(historyRows([week(JAN_17)], skipping(member([JAN_3]), [JAN_17]), JAN_3)).toEqual([{ week: week(JAN_17), marker: "skipped", amountCents: 0, line: "skipped" }]);
  });

  it("AC7: a past week both closed and skipped is No meal, Closed, at 0: closed wins", () => {
    const closed = week(JAN_17, { closed: true });
    expect(historyRows([closed], skipping(member([JAN_3]), [JAN_17]), JAN_3)).toEqual([{ week: closed, marker: "noMeal", amountCents: 0, line: "closed" }]);
  });
});

// Issue 139: a cancelled subscription's Upcoming weeks keep only its paid rows, with no button: the one rule, owned here.
// The pages check one case through it (app/account/weeks/page.test.ts).
describe("AC5 (issue 139) — upcomingRows for a cancelled subscription", () => {
  it("AC5: only the paid weeks are listed, each Paid with no button; coming, skipped and closed weeks are left out", () => {
    const weeks = [week(FEB_7), week(FEB_14, { closed: true }), week(FEB_21), week(FEB_28), week(MAR_7)];
    const ledger = skipping(member([FEB_7, FEB_14, MAR_7]), [FEB_28]);
    expect(upcomingRows(weeks, ledger, PRODUCT, true)).toEqual([
      { week: week(FEB_7), marker: "paid", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_7 },
      { week: week(MAR_7), marker: "paid", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: MAR_7 },
    ]);
  });

  it("AC4: an unused week credit lands on no week: the week it would have been made is not listed", () => {
    const weeks = [week(FEB_7, { closed: true }), week(FEB_14), week(FEB_21)];
    const ledger = member([FEB_7, FEB_21], [FEB_7]);
    expect(markers(upcomingRows(weeks, ledger, PRODUCT, true))).toEqual([[FEB_21, "paid"]]);
  });
});

// Issue 139: the last pickup, the one home account home, /account/cancel and the admin confirm read it from.
describe("issue 139 — lastPickup", () => {
  const JAN_17 = "2027-01-17";
  const JAN_24 = "2027-01-24";
  const JAN_31 = "2027-01-31";
  /** History as pastWeeks lists it, newest first. */
  const history = (weeks: AdminWeek[], ledger: MemberWeeks): HistoryRow[] => historyRows(weeks, ledger, "2027-01-03");

  it("AC5: the latest paid Upcoming week is the last pickup, still to come", () => {
    const ledger = member(["2027-01-03", FEB_7, FEB_21]);
    const rows = upcomingRows([week(FEB_7), week(FEB_14), week(FEB_21), week(FEB_28)], ledger, PRODUCT);
    expect(lastPickup(rows, history([week(JAN_31), week(JAN_24)], ledger))).toEqual({ week: week(FEB_21), passed: false });
  });

  it("AC5: with no paid Upcoming week, the latest paid History week is the last pickup, passed, though History lists it newest first", () => {
    const ledger = member([JAN_17, JAN_24]);
    const rows = upcomingRows([week(FEB_7), week(FEB_14)], ledger, PRODUCT);
    expect(lastPickup(rows, history([week(JAN_31), week(JAN_24), week(JAN_17)], ledger))).toEqual({ week: week(JAN_24), passed: true });
  });

  it("AC5: a week closed after it was paid holds a week credit and is no pickup, in Upcoming weeks or in History", () => {
    const ledger = member([JAN_17, JAN_24, FEB_7, FEB_14]);
    const upcoming = upcomingRows([week(FEB_7), week(FEB_14, { closed: true })], ledger, PRODUCT);
    expect(lastPickup(upcoming, [])).toEqual({ week: week(FEB_7), passed: false });
    const past = history([week(JAN_24, { closed: true }), week(JAN_17)], ledger);
    expect(lastPickup(upcomingRows([week(FEB_21)], member([]), PRODUCT), past)).toEqual({ week: week(JAN_17), passed: true });
  });

  it("AC5: with no paid week in either list there is no last pickup; guards the cases above", () => {
    const ledger = skipping(member([JAN_17], [JAN_17]), [FEB_14]);
    const upcoming = upcomingRows([week(FEB_7), week(FEB_14)], ledger, PRODUCT);
    expect(lastPickup(upcoming, history([week(JAN_17, { closed: true })], ledger))).toBeNull();
  });
});

// Issue 150: a paid row a week credit paid (`weekCredit` true) is a Week credit week whose week credit is used, on both
// lists; a closed week still comes first. Where an unspent week credit lands is AC5 (issue 155)'s, above, and that the
// run spends it on that week is src/charge-run.test.ts's.
describe("issue 150 — a week paid by a week credit, on Upcoming weeks and History", () => {
  const JAN_3 = "2027-01-03";
  const JAN_17 = "2027-01-17";

  it("AC10: an open week paid by a week credit is Week credit, used, with no charge date and no button; a week credit only predicted is Week credit, not used", () => {
    // February 7 closed after it was paid; February 14 paid by a week credit; the unspent one granted for January 31
    // passes over both to February 21.
    const weeks = [week(FEB_7, { closed: true }), week(FEB_14), week(FEB_21)];
    const rows = upcomingRows(weeks, creditPaid(member([FEB_7], ["2027-01-31"]), [FEB_14]), PRODUCT);
    expect(rows.slice(1)).toEqual([
      { week: week(FEB_14), marker: "weekCredit", closedPaid: false, weekCreditUsed: true, chargeDate: null, action: null, picksWeek: FEB_14 },
      { week: week(FEB_21), marker: "weekCredit", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: "skip", picksWeek: "2027-01-31" },
    ]);
  });

  it("AC9: a cancelled subscription's week paid by a week credit stays listed, as a paid week does: Week credit, used, no button", () => {
    const weeks = [week(FEB_7), week(FEB_14), week(FEB_21)];
    expect(upcomingRows(weeks, creditPaid(member([FEB_7]), [FEB_14]), PRODUCT, true)).toEqual([
      { week: week(FEB_7), marker: "paid", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_7 },
      { week: week(FEB_14), marker: "weekCredit", closedPaid: false, weekCreditUsed: true, chargeDate: null, action: null, picksWeek: FEB_14 },
    ]);
  });

  it("AC8: a week paid by a week credit that later closed is Closed, closed after it was paid: closed comes first", () => {
    const rows = upcomingRows([week(FEB_14, { closed: true })], creditPaid(member([]), [FEB_14]), PRODUCT);
    expect(rows).toEqual([expect.objectContaining({ marker: "closed", closedPaid: true, chargeDate: null, action: null })]);
  });

  it("AC10: a past week paid by a week credit is Week credit in History, at 0, with the week credit line", () => {
    expect(historyRows([week(JAN_17)], creditPaid(member([JAN_3]), [JAN_17]), JAN_3)).toEqual([{ week: week(JAN_17), marker: "weekCredit", amountCents: 0, line: "weekCredit" }]);
  });

  it("AC8: a past week paid by a week credit that later closed is No meal in History, closed after it was paid, at 0", () => {
    const closed = week(JAN_17, { closed: true });
    expect(historyRows([closed], creditPaid(member([JAN_3]), [JAN_17]), JAN_3)).toEqual([{ week: closed, marker: "noMeal", amountCents: 0, line: "closedPaid" }]);
  });
});

// Issue 150: lastPickup over rows as upcomingRows and historyRows give them, built by hand so each case is the row
// shape alone.
describe("AC10 (issue 150) — lastPickup counts a week paid by a week credit", () => {
  const upcomingRow = (weekOf: string, marker: UpcomingRow["marker"], weekCreditUsed = false): UpcomingRow => ({
    week: week(weekOf),
    marker,
    closedPaid: false,
    weekCreditUsed,
    chargeDate: null,
    action: null,
    picksWeek: weekOf,
  });
  const historyRow = (weekOf: string, marker: HistoryRow["marker"], line: HistoryRow["line"]): HistoryRow => ({ week: week(weekOf), marker, amountCents: 0, line });

  it("AC10: an Upcoming week paid by a week credit, after the last paid one, is the last pickup, still to come", () => {
    const rows = [upcomingRow(FEB_7, "paid"), upcomingRow(FEB_14, "weekCredit", true)];
    expect(lastPickup(rows, [])).toEqual({ week: week(FEB_14), passed: false });
  });

  it("AC10: with none on Upcoming weeks, a History week paid by a week credit, after the last paid one, is the last pickup, passed", () => {
    const history = [historyRow("2027-01-24", "weekCredit", "weekCredit"), historyRow("2027-01-17", "paid", "paid")];
    expect(lastPickup([upcomingRow(FEB_7, "coming")], history)).toEqual({ week: week("2027-01-24"), passed: true });
  });

  it("AC10: a week credit only predicted on Upcoming weeks, with no ledger row, is no pickup: the last paid week is", () => {
    const rows = [upcomingRow(FEB_7, "paid"), upcomingRow(FEB_14, "weekCredit", false)];
    expect(lastPickup(rows, [])).toEqual({ week: week(FEB_7), passed: false });
  });
});

// Issue 198: a locked subscription's weeks. A subscription is locked while it is active and holds a declined ledger row;
// `lockedWeek` is that one answer, and `upcomingRows` takes it as the declined week. Buttons, Locked, the declined week and
// where a week credit lands while locked are tested here and nowhere else: the page and the actions take one locked and
// one unlocked case through them (app/account/weeks/*.test.ts). What a row says on screen is each page's test.

/** Issue 198: the same ledger with `locked` rows for `locked`, and `declined` rows for `declined`. */
const holding = (ledger: MemberWeeks, { locked = [], declined = [] }: { locked?: string[]; declined?: string[] }): MemberWeeks => ({ ...ledger, locked, declined });

describe("AC1 (issue 198) — lockedWeek: whether a subscription is locked", () => {
  /** A subscription as the account pages read it, `status`, holding a declined row for `declinedWeek` or none. */
  const subscription = (status: MemberSubscription["status"], declinedWeek: string | null): MemberSubscription => ({
    subscriptionId: "subscription",
    pickupDate: "2027-01-03",
    firstDay: "2027-01-03",
    lastDay: "2027-01-04",
    moved: false,
    chargedDate: "2026-12-01",
    firstChargeCents: 4500,
    weeklyCents: 4500,
    options: [],
    optionsFromWeek: "2027-01-03",
    choices: {},
    status,
    cancelledAt: status === "cancelled" ? new Date("2027-02-03T17:00:00.000Z") : null,
    declinedWeek,
    needsCard: false,
  });

  it("AC1: an active subscription holding a declined row is locked: lockedWeek is the declined week", () => {
    expect(lockedWeek(subscription("active", FEB_7))).toBe(FEB_7);
  });

  it("AC1: a cancelled subscription is never locked, though it holds a declined row, and an active one holding none is not: null; guards the case above", () => {
    expect(lockedWeek(subscription("cancelled", FEB_7))).toBeNull();
    expect(lockedWeek(subscription("active", null))).toBeNull();
  });
});

describe("AC1 (issue 198) — upcomingRows: no button while locked", () => {
  it("AC1: with a declined week, no listed week has a button: neither a Coming nor a Skipped week before its cutoff", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21), week(FEB_28)];
    const ledger = holding(skipping(member([]), [FEB_21]), { declined: [FEB_7] });
    expect(upcomingRows(weeks, ledger, PRODUCT, false, FEB_7).map((row) => [row.week.weekOf, row.action])).toEqual([
      [FEB_7, null],
      [FEB_14, null],
      [FEB_21, null],
      [FEB_28, null],
    ]);
  });
});

describe("AC6 (issue 198) — upcomingRows: the weeks after the declined week are Locked", () => {
  it("AC6: an open week after the declined week, with no paid or skipped row, is Locked, with no charge date and no button", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21)];
    const rows = upcomingRows(weeks, holding(member([]), { declined: [FEB_7] }), PRODUCT, false, FEB_7);
    expect(rows.slice(1)).toEqual([
      { week: week(FEB_14), marker: "locked", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_14 },
      { week: week(FEB_21), marker: "locked", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_21 },
    ]);
  });
});

describe("AC7 (issue 198) — upcomingRows: a week holding a locked row", () => {
  // January 31 was declined; the run at February 7's cutoff wrote February 7 a locked row; then a card update paid
  // January 31, so there is no declined week any more.
  const afterUpdate = holding(member(["2027-01-31"]), { locked: [FEB_7] });

  it("AC7: a week holding a locked row is Locked, though its cutoff has passed and its pickup is to come, and after the card update, with no declined week", () => {
    const rows = upcomingRows([pastCutoff(week(FEB_7)), week(FEB_14)], afterUpdate, PRODUCT, false, null);
    expect(rows[0]).toEqual({ week: pastCutoff(week(FEB_7)), marker: "locked", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_7 });
  });

  it("AC7: a closed week holding a locked row is Closed: closed wins; guards the case above", () => {
    const rows = upcomingRows([week(FEB_7, { closed: true }), week(FEB_14)], afterUpdate, PRODUCT, false, null);
    expect(rows[0]).toMatchObject({ marker: "closed", closedPaid: false, chargeDate: null, action: null });
  });
});

describe("AC8 (issue 198) — upcomingRows: Skipped, Closed and Paid weeks after the declined week", () => {
  it("AC8: each keeps its marker, with no button", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21, { closed: true }), week(FEB_28), week(MAR_7)];
    const ledger = holding(skipping(member([FEB_14]), [FEB_28]), { declined: [FEB_7] });
    expect(actions(upcomingRows(weeks, ledger, PRODUCT, false, FEB_7)).slice(1, 4)).toEqual([
      [FEB_14, "paid", null],
      [FEB_21, "closed", null],
      [FEB_28, "skipped", null],
    ]);
  });
});

describe("AC9 (issue 198) — upcomingRows: a week credit lands on no Locked week", () => {
  it("AC9: while locked, an unspent week credit lands on none of the Locked weeks after the declined week", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21)];
    const ledger = holding(member([], ["2027-01-31"]), { declined: [FEB_7] });
    expect(markers(upcomingRows(weeks, ledger, PRODUCT, false, FEB_7))).toEqual([
      [FEB_7, "declined"],
      [FEB_14, "locked"],
      [FEB_21, "locked"],
    ]);
  });

  it("AC9: after the card update, a week credit passes over a week holding a locked row to the next week that qualifies", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21)];
    const ledger = holding(member(["2027-01-31"], ["2027-01-24"]), { locked: [FEB_7] });
    expect(markers(upcomingRows(weeks, ledger, PRODUCT, false, null))).toEqual([
      [FEB_7, "locked"],
      [FEB_14, "weekCredit"],
      [FEB_21, "coming"],
    ]);
  });
});

describe("AC10 (issue 198) — historyRows: a past week holding a locked row", () => {
  const JAN_3 = "2027-01-03";

  it("AC10: it is Locked, at 0, with the locked line", () => {
    expect(historyRows([week("2027-01-24")], holding(member([JAN_3]), { locked: ["2027-01-24"] }), JAN_3)).toEqual([
      { week: week("2027-01-24"), marker: "locked", amountCents: 0, line: "locked" },
    ]);
  });

  it("AC10: it is listed in the order given, among the other listed weeks", () => {
    const weeks = [week("2027-01-31"), week("2027-01-24"), week("2027-01-17"), week("2027-01-10")];
    const ledger = holding(member([JAN_3, "2027-01-24"]), { locked: ["2027-01-31", "2027-01-17"] });
    expect(historyRows(weeks, ledger, JAN_3).map((row) => [row.week.weekOf, row.marker])).toEqual([
      ["2027-01-31", "locked"],
      ["2027-01-24", "paid"],
      ["2027-01-17", "locked"],
    ]);
  });

  it("AC10: a closed past week holding a locked row is No meal, Closed, at 0: closed wins; guards the cases above", () => {
    const closed = week("2027-01-24", { closed: true });
    expect(historyRows([closed], holding(member([JAN_3]), { locked: ["2027-01-24"] }), JAN_3)).toEqual([{ week: closed, marker: "noMeal", amountCents: 0, line: "closed" }]);
  });
});

describe("AC11 (issue 198) — upcomingRows: the declined week", () => {
  it("AC11: the declined week's row is Card declined, with no charge date and no button", () => {
    const rows = upcomingRows([pastCutoff(week(FEB_7)), week(FEB_14)], holding(member([]), { declined: [FEB_7] }), PRODUCT, false, FEB_7);
    expect(rows[0]).toEqual({ week: pastCutoff(week(FEB_7)), marker: "declined", closedPaid: false, weekCreditUsed: false, chargeDate: null, action: null, picksWeek: FEB_7 });
  });

  it("AC11: closed by an admin, the declined week is Closed instead, and the weeks after it are still Locked", () => {
    const weeks = [pastCutoff(week(FEB_7, { closed: true })), week(FEB_14)];
    expect(markers(upcomingRows(weeks, holding(member([]), { declined: [FEB_7] }), PRODUCT, false, FEB_7))).toEqual([
      [FEB_7, "closed"],
      [FEB_14, "locked"],
    ]);
  });
});

describe("AC12 (issue 198) — historyRows: a past declined week", () => {
  const JAN_3 = "2027-01-03";

  it("AC12: a past week holding a declined row, unpaid, is Card declined, at 0, with the declined line", () => {
    expect(historyRows([week("2027-01-31")], holding(member([JAN_3]), { declined: ["2027-01-31"] }), JAN_3)).toEqual([
      { week: week("2027-01-31"), marker: "declined", amountCents: 0, line: "declined" },
    ]);
  });

  it("AC12: closed by an admin, it is No meal, Closed, at 0, as any closed week; guards the case above", () => {
    const closed = week("2027-01-31", { closed: true });
    expect(historyRows([closed], holding(member([JAN_3]), { declined: ["2027-01-31"] }), JAN_3)).toEqual([{ week: closed, marker: "noMeal", amountCents: 0, line: "closed" }]);
  });
});

describe("AC14 (issue 198) — upcomingRows: once the card update pays the declined week", () => {
  it("AC14: the weeks with no locked row are Coming again, each with Skip; guards AC1 and AC6", () => {
    const weeks = [pastCutoff(week(FEB_7)), week(FEB_14), week(FEB_21)];
    const ledger = holding(member(["2027-01-31"]), { locked: [FEB_7] });
    expect(actions(upcomingRows(weeks, ledger, PRODUCT, false, null)).slice(1)).toEqual([
      [FEB_14, "coming", "skip"],
      [FEB_21, "coming", "skip"],
    ]);
  });
});

// Issue 243: the week whose picks a row's meal comes from, which the page reads the rolldown's dishes by. Every whole row
// above carries one; where a week credit lands is AC5 (issue 155)'s.
describe("AC9 (issue 243) — upcomingRows: the week whose picks each row's meal comes from", () => {
  const picksWeeks = (rows: UpcomingRow[]) => rows.map((row) => [row.week.weekOf, row.marker, row.picksWeek]);

  it("AC9: a week an unspent week credit lands on reads the picks of the week the credit was granted for, each of two its own; the week after reads its own", () => {
    const weeks = [week(FEB_7), week(FEB_14), week(FEB_21)];
    expect(picksWeeks(upcomingRows(weeks, member([], ["2027-01-31", "2027-01-24"]), PRODUCT))).toEqual([
      [FEB_7, "weekCredit", "2027-01-24"],
      [FEB_14, "weekCredit", "2027-01-31"],
      [FEB_21, "coming", FEB_21],
    ]);
  });

  it("AC9: every other week reads its own: closed, paid, paid by a week credit, skipped and coming", () => {
    const weeks = [week(FEB_7, { closed: true }), week(FEB_14), week(FEB_21), week(FEB_28), week(MAR_7)];
    const ledger = skipping(creditPaid(member([FEB_7, FEB_14]), [FEB_21]), [FEB_28]);
    expect(picksWeeks(upcomingRows(weeks, ledger, PRODUCT))).toEqual([
      [FEB_7, "closed", FEB_7],
      [FEB_14, "paid", FEB_14],
      [FEB_21, "weekCredit", FEB_21],
      [FEB_28, "skipped", FEB_28],
      [MAR_7, "coming", MAR_7],
    ]);
  });
});
