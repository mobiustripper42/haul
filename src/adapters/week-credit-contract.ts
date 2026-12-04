/**
 * The week credit repository contract, run against both adapters like `runRepositoryContract` (DEC-010).
 *
 * `runWeekCreditContract` is issue 149's: closing and reopening a week, and the week credits closing grants. It
 * takes `addProduct` and the seam each adapter's repository test file passes in: `addLedgerRow`, a ledger row
 * as the charge run would write it. The fake has a method for it; Postgres writes it with raw SQL. A week credit is
 * spent only through `enrolWeek` (issue 150), and a subscription's picks change only through `switchPicks` (issue
 * 138), both on the port.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Language } from "../i18n.js";
import type { Member } from "../members.js";
import { cutoffInstant, type ChangedWeek } from "../pickup-week.js";
import type { PendingSignup, Repository, WeekDue } from "../ports/repository.js";
import type { ProductInput, ProductWithOptions } from "../products.js";
import { BOX, UUID } from "./contract-helpers.js";

type LedgerStatus = PendingSignup["ledgerStatus"];

export function runWeekCreditContract(
  name: string,
  make: () => Promise<Repository>,
  addProduct: (input: ProductInput) => Promise<ProductWithOptions>,
  addLedgerRow: (subscriptionId: string, pickupDate: string, status: LedgerStatus, amountCents: number) => Promise<string>,
  reset?: () => Promise<void>,
): void {
  // Issue 149. The weeks are BOX's: January 24's cutoff is the end of Monday the 18th. The repository checks no
  // cutoff (the core does), so the times here are only what each call is given.
  describe(`Week credit repository contract — ${name}`, () => {
    const WEEK = "2027-01-24";
    const NEXT = "2027-01-31";
    const EARLIER = "2027-01-17";
    const PAID_AT = new Date("2027-01-05T15:00:00.000Z");
    const CLOSED_AT = new Date("2027-01-12T15:00:00.000Z");
    const LATER = new Date("2027-01-13T15:00:00.000Z");

    let repo: Repository;
    let product: ProductWithOptions;
    let members = 0;

    beforeEach(async () => {
      if (reset) await reset();
      repo = await make();
      product = await addProduct(BOX);
    });

    /** The option ids at `size` and `menu` of `on`. */
    const picks = (size: number, menu: number, on: ProductWithOptions = product): string[] => {
      const [sizes, menus] = on.optionTypes;
      return [sizes?.options[size]?.id ?? "no such size", menus?.options[menu]?.id ?? "no such menu"];
    };

    const choicesOf = (ids: string[], on: ProductWithOptions = product): Record<string, string> =>
      Object.fromEntries(on.optionTypes.map((type, i) => [type.id, ids[i] ?? "no such option"]));

    const sorted = (ids: readonly string[] | undefined) => [...(ids ?? [])].sort();

    /** Issue 138: the set at `size` and `menu` of `product` as a read gives it: each type's name and its option's. */
    const meal = (size: number, menu: number): { typeName: string; optionName: string }[] => {
      const [sizes, menus] = product.optionTypes;
      return [
        { typeName: sizes?.name ?? "no size type", optionName: sizes?.options[size]?.name ?? "no such size" },
        { typeName: menus?.name ?? "no menu type", optionName: menus?.options[menu]?.name ?? "no such menu" },
      ];
    };

    /** Issue 138: `switchPicks` to the options at `size` and `menu` from `fromWeek` on, at `weeklyCents`. */
    const switchTo = (subscriptionId: string, size: number, menu: number, fromWeek: string, weeklyCents: number) =>
      repo.switchPicks(subscriptionId, choicesOf(picks(size, menu)), fromWeek, weeklyCents);

    /** A new member's pending rows for `week`, picking `ids`. */
    const pendingFor = async (week: string, ids: string[] = picks(0, 0), on: ProductWithOptions = product): Promise<PendingSignup> => {
      const memberId = (await repo.createMember({ email: `member-${++members}@example.com` })).id;
      const signup = await repo.savePendingSignup({
        memberId,
        productId: on.id,
        choices: choicesOf(ids, on),
        firstChargeCents: 5000,
        weeklyCents: 5000,
        pickupDate: week,
        consentText: "I agree to a weekly charge of $50.",
        consentAt: PAID_AT,
      });
      expect(signup.ledgerId).not.toBe("");
      return signup;
    };

    const confirm = (signup: PendingSignup, at: Date = PAID_AT) =>
      repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, at);

    /** A new member's signup for `week`, charged at signup: an active subscription with a paid row for the week. */
    const paidFor = async (week: string, ids?: string[], on?: ProductWithOptions): Promise<PendingSignup> => {
      const signup = await pendingFor(week, ids, on);
      expect(await confirm(signup)).toBe("confirmed");
      return signup;
    };

    const close = (week: string, note: string | null = "Kitchen flooded", at: Date = CLOSED_AT) => repo.closePickupWeek(product.id, week, note, at);

    const credits = async (week: string = WEEK) =>
      [...(await repo.listWeekCredits(product.id, week))].sort((a, b) => a.subscriptionId.localeCompare(b.subscriptionId));

    const changedWeek = async (week: string = WEEK): Promise<ChangedWeek | null> =>
      (await repo.listChangedWeeks(product.id, week)).find((changed) => changed.weekOf === week) ?? null;

    describe("AC2 — closing a week", () => {
      it("AC2: closePickupWeek closes the week at the time given, with its note", async () => {
        await close(WEEK, "Kitchen flooded");
        expect(await changedWeek()).toEqual({ weekOf: WEEK, closedAt: CLOSED_AT, note: "Kitchen flooded", firstDay: null, lastDay: null });
      });

      it("AC2: closed with no note, its note is null", async () => {
        await close(WEEK, null);
        expect(await changedWeek()).toEqual({ weekOf: WEEK, closedAt: CLOSED_AT, note: null, firstDay: null, lastDay: null });
      });

      it("AC7: closing a moved week keeps its days", async () => {
        await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-23", lastDay: "2027-01-24" });
        await close(WEEK, "Kitchen flooded");
        expect(await changedWeek()).toEqual({ weekOf: WEEK, closedAt: CLOSED_AT, note: "Kitchen flooded", firstDay: "2027-01-23", lastDay: "2027-01-24" });
      });
    });

    describe("AC3 — the week credits closing grants", () => {
      it("AC3: each subscription with a paid row for the week gets one week credit for that row, granted at the closing time and unspent", async () => {
        const ada = await paidFor(WEEK);
        const grace = await paidFor(WEEK);
        await close(WEEK);
        const expected = [ada, grace]
          .map((signup) => ({
            id: expect.stringMatching(UUID),
            subscriptionId: signup.subscriptionId,
            grantedFor: signup.ledgerId,
            spentOn: null,
            grantedAt: CLOSED_AT,
            optionIds: expect.any(Array),
          }))
          .sort((a, b) => a.subscriptionId.localeCompare(b.subscriptionId));
        expect(await credits()).toEqual(expected);
      });

      it("AC3: a paid row the charge run wrote, on a subscription that started earlier, gets one too", async () => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, "paid", 5000);
        await close(WEEK);
        const found = await credits();
        expect(found.map((credit) => credit.subscriptionId)).toEqual([signup.subscriptionId]);
        expect(found[0]?.grantedFor).toMatch(UUID);
        expect(found[0]?.grantedFor).not.toBe(signup.ledgerId);
      });

      it("AC3: a pending row and a declined row get none, at signup or from the run: only the paid row does", async () => {
        const paid = await paidFor(WEEK);
        await pendingFor(WEEK);
        const declined = await pendingFor(WEEK);
        await repo.recordSignupDecline(declined.ledgerId);
        const runPending = await paidFor(EARLIER);
        await addLedgerRow(runPending.subscriptionId, WEEK, "pending", 5000);
        const runDeclined = await paidFor(EARLIER);
        await addLedgerRow(runDeclined.subscriptionId, WEEK, "declined", 5000);
        await close(WEEK);
        expect((await credits()).map((credit) => credit.subscriptionId)).toEqual([paid.subscriptionId]);
      });

      it("AC3: another week's paid row and another product's paid row for the same week get none", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        const paid = await paidFor(WEEK);
        await paidFor(EARLIER);
        await paidFor(WEEK, picks(0, 0, crate), crate);
        await close(WEEK);
        expect((await credits()).map((credit) => credit.subscriptionId)).toEqual([paid.subscriptionId]);
        expect(await repo.listWeekCredits(crate.id, WEEK)).toEqual([]);
      });

      it("AC3: a close that its withActor rolls back leaves the week open and grants nothing", async () => {
        await paidFor(WEEK);
        const failure = new Error("fn failed after closing");
        await expect(
          repo.withActor(null, async (r) => {
            await r.closePickupWeek(product.id, WEEK, "Kitchen flooded", CLOSED_AT);
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await changedWeek()).toBeNull();
        expect(await credits()).toEqual([]);
      });
    });

    describe("AC4 — a week credit holds the picks that were charged", () => {
      it("AC4: a week credit holds the subscription's full set of picks", async () => {
        await paidFor(WEEK, picks(1, 1));
        await close(WEEK);
        expect((await credits()).map((credit) => sorted(credit.optionIds))).toEqual([sorted(picks(1, 1))]);
      });

      // Issue 138, DEC-033: a week credit holds the set in effect for the week of the ledger row it answers for.
      it("AC4: a switch made before the closing starts at a later week, so the week credit holds the paid week's picks", async () => {
        const signup = await paidFor(WEEK, picks(0, 0));
        await switchTo(signup.subscriptionId, 1, 0, NEXT, 8000);
        await close(WEEK);
        expect((await credits()).map((credit) => sorted(credit.optionIds))).toEqual([sorted(picks(0, 0))]);
      });

      it("AC4 (issue 138): a week credit holds the set in effect for the week it answers for: neither the signup's nor the newest", async () => {
        const signup = await paidFor(EARLIER, picks(0, 0));
        await switchTo(signup.subscriptionId, 1, 0, WEEK, 8000);
        await addLedgerRow(signup.subscriptionId, WEEK, "paid", 8000);
        await switchTo(signup.subscriptionId, 1, 1, NEXT, 8000);
        await close(WEEK);
        expect((await credits()).map((credit) => sorted(credit.optionIds))).toEqual([sorted(picks(1, 0))]);
      });

      it("AC4: changing the subscription's picks after the grant does not change the week credit", async () => {
        const signup = await paidFor(WEEK, picks(1, 1));
        await close(WEEK);
        await switchTo(signup.subscriptionId, 0, 0, WEEK, 5000);
        expect((await credits()).map((credit) => sorted(credit.optionIds))).toEqual([sorted(picks(1, 1))]);
      });
    });

    describe("AC5 — a week closed twice", () => {
      it("AC5: a second close grants no second week credit, and the first closing time is kept", async () => {
        const signup = await paidFor(WEEK);
        await close(WEEK, "Kitchen flooded", CLOSED_AT);
        await close(WEEK, "Kitchen flooded", LATER);
        expect(await credits()).toEqual([expect.objectContaining({ subscriptionId: signup.subscriptionId, grantedAt: CLOSED_AT })]);
        expect((await changedWeek())?.closedAt).toEqual(CLOSED_AT);
      });
    });

    describe("AC7 — reopening a week", () => {
      it("AC7: a reopened week with no move is ordinary again, no row, and the week credits its closing granted are gone", async () => {
        await paidFor(WEEK);
        await close(WEEK, "Kitchen flooded");
        expect(await credits()).toHaveLength(1);
        await repo.reopenPickupWeek(product.id, WEEK);
        expect(await changedWeek()).toBeNull();
        expect(await credits()).toEqual([]);
      });

      it("AC7: a move on the week stays: open again, the note cleared, the days kept", async () => {
        await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-23", lastDay: "2027-01-24" });
        await close(WEEK, "Kitchen flooded");
        expect((await changedWeek())?.closedAt).toEqual(CLOSED_AT);
        await repo.reopenPickupWeek(product.id, WEEK);
        expect(await changedWeek()).toEqual({ weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-23", lastDay: "2027-01-24" });
      });

      it("AC7: it withdraws that week's week credits and no other week's", async () => {
        await paidFor(WEEK);
        const next = await paidFor(NEXT);
        await close(WEEK);
        await close(NEXT);
        expect(await credits(NEXT)).toHaveLength(1);
        await repo.reopenPickupWeek(product.id, WEEK);
        expect(await credits(WEEK)).toEqual([]);
        expect((await credits(NEXT)).map((credit) => credit.subscriptionId)).toEqual([next.subscriptionId]);
      });

      it("AC7, AC5: a week reopened and closed again grants its week credits again, once, at the new closing", async () => {
        await paidFor(WEEK);
        await close(WEEK, "Kitchen flooded", CLOSED_AT);
        await repo.reopenPickupWeek(product.id, WEEK);
        await close(WEEK, null, LATER);
        expect(await credits()).toEqual([expect.objectContaining({ grantedAt: LATER })]);
      });
    });

    describe("AC10 — no row is an ordinary week", () => {
      it("AC10: savePickupWeek with no close, no move and no note leaves the week with no row", async () => {
        await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: "2027-01-23", lastDay: "2027-01-24" });
        await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: null, lastDay: null });
        expect(await repo.listChangedWeeks(product.id, EARLIER)).toEqual([]);
      });

      it("AC10: a week left with only its note keeps its row, which guards the delete above", async () => {
        const noted: ChangedWeek = { weekOf: WEEK, closedAt: null, note: "Heads up", firstDay: null, lastDay: null };
        await repo.savePickupWeek(product.id, { ...noted, firstDay: "2027-01-23", lastDay: "2027-01-24" });
        await repo.savePickupWeek(product.id, noted);
        expect(await repo.listChangedWeeks(product.id, EARLIER)).toEqual([noted]);
      });
    });

    describe("AC12 — a signup confirmed paid after its week closed", () => {
      it("AC12: a signup pending when its week closes gets its week credit when it confirms paid, granted at the confirmation's time", async () => {
        const signup = await pendingFor(WEEK, picks(1, 1));
        await close(WEEK);
        expect(await credits()).toEqual([]);
        expect(await confirm(signup, LATER)).toBe("confirmed");
        const found = await credits();
        expect(found).toEqual([
          { id: expect.stringMatching(UUID), subscriptionId: signup.subscriptionId, grantedFor: signup.ledgerId, spentOn: null, grantedAt: LATER, optionIds: expect.any(Array) },
        ]);
        expect(sorted(found[0]?.optionIds)).toEqual(sorted(picks(1, 1)));
      });

      it("AC12: a confirmation for an open week grants nothing, though another week is closed", async () => {
        const signup = await pendingFor(WEEK);
        await close(NEXT);
        expect(await confirm(signup, LATER)).toBe("confirmed");
        expect(await credits(WEEK)).toEqual([]);
        expect(await credits(NEXT)).toEqual([]);
      });

      it('AC12, AC5: a replayed confirmation ("already") grants no second week credit', async () => {
        const signup = await pendingFor(WEEK);
        await close(WEEK);
        await confirm(signup, LATER);
        expect(await confirm(signup, LATER)).toBe("already");
        expect(await credits()).toHaveLength(1);
      });
    });

    describe("AC14 — listWeekCounts", () => {
      it("AC14: per week from the date on, the paid rows, from signup and from the run, and the week credits granted", async () => {
        await paidFor(WEEK);
        const runRow = await paidFor(EARLIER);
        await addLedgerRow(runRow.subscriptionId, WEEK, "paid", 5000);
        await pendingFor(WEEK);
        await paidFor(NEXT);
        await close(WEEK);
        const counts = await repo.listWeekCounts(product.id, WEEK);
        expect(counts.get(WEEK)).toEqual({ paid: 2, weekCredits: 2 });
        expect(counts.get(NEXT)).toEqual({ paid: 1, weekCredits: 0 });
        expect(counts.has(EARLIER)).toBe(false);
      });

      it("AC14: another product's rows are not counted", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        await paidFor(WEEK);
        await paidFor(WEEK, picks(0, 0, crate), crate);
        expect((await repo.listWeekCounts(product.id, WEEK)).get(WEEK)).toEqual({ paid: 1, weekCredits: 0 });
      });
    });

    // Issue 155: what a member's account pages read of one subscription. Neither list's order is part of the
    // contract, so each is sorted here.
    describe("issue 155 — listMemberWeeks", () => {
      const weeksOf = async (subscriptionId: string) => {
        const found = await repo.listMemberWeeks(subscriptionId);
        return {
          paid: [...found.paid].sort((a, b) => a.weekOf.localeCompare(b.weekOf)),
          weekCredits: [...found.weekCredits].sort((a, b) => a.grantedForWeek.localeCompare(b.grantedForWeek)),
        };
      };

      it("AC3 (issue 155): the subscription's paid rows, from signup and from the charge run, each with its week and the amount charged", async () => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, "paid", 4200);
        expect((await weeksOf(signup.subscriptionId)).paid).toEqual([
          { weekOf: EARLIER, amountCents: 5000, weekCredit: false, options: meal(0, 0) },
          { weekOf: WEEK, amountCents: 4200, weekCredit: false, options: meal(0, 0) },
        ]);
      });

      it("AC3 (issue 155): a pending row and a declined row are not paid rows, and another subscription's paid row is not this one's", async () => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, "pending", 5000);
        await addLedgerRow(signup.subscriptionId, NEXT, "declined", 5000);
        await paidFor(WEEK);
        expect((await weeksOf(signup.subscriptionId)).paid).toEqual([{ weekOf: EARLIER, amountCents: 5000, weekCredit: false, options: meal(0, 0) }]);
      });

      it("AC5 (issue 155): its unspent week credits, each with the week of the paid row it was granted for; another subscription's are not its", async () => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, "paid", 5000);
        await paidFor(WEEK);
        await close(EARLIER);
        await close(WEEK);
        expect((await weeksOf(signup.subscriptionId)).weekCredits).toEqual([{ grantedForWeek: EARLIER }, { grantedForWeek: WEEK }]);
      });

      it("AC5 (issue 155): a week credit the charge run spent is left out", async () => {
        const signup = await paidFor(WEEK);
        await close(WEEK);
        // Issue 150: NEXT enrolled spends WEEK's week credit on NEXT's row; NEXT then closed grants a week credit for that
        // row, unspent.
        await repo.enrolWeek(product.id, NEXT, cutoffInstant(product, NEXT), 0);
        await close(NEXT);
        expect((await weeksOf(signup.subscriptionId)).weekCredits).toEqual([{ grantedForWeek: NEXT }]);
      });

      it("AC3 (issue 155): an unknown id and a string that isn't a UUID give nothing", async () => {
        await paidFor(WEEK);
        for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
          expect(await repo.listMemberWeeks(id)).toEqual({ paid: [], weekCredits: [], skipped: [], locked: [], declined: [] });
        }
      });
    });

    // Issue 198: the weeks of a subscription's `locked` and `declined` rows, each in date order, as the account pages
    // read them to mark a week Locked or Card declined (src/account-weeks.test.ts). A locked row is `enrolWeek`'s
    // (issue 196), written here later week first so the order read is the repository's own.
    describe("issue 198 — listMemberWeeks' locked and declined weeks", () => {
      const FEB_7 = "2027-02-07";

      it("AC7 (issue 198): the subscription's locked rows' weeks, in date order; another subscription's are not its, and a declined row is not a locked one", async () => {
        const ada = await paidFor(EARLIER);
        const grace = await paidFor(EARLIER);
        await addLedgerRow(ada.subscriptionId, WEEK, "declined", 5000);
        await addLedgerRow(grace.subscriptionId, WEEK, "declined", 5000);
        await repo.enrolWeek(product.id, FEB_7, cutoffInstant(product, FEB_7), 0);
        await repo.enrolWeek(product.id, NEXT, cutoffInstant(product, NEXT), 0);
        expect((await repo.listMemberWeeks(ada.subscriptionId)).locked).toEqual([NEXT, FEB_7]);
      });

      it("AC12 (issue 198): the subscription's declined rows' weeks, in date order; its paid, pending and skipped rows and another subscription's declined row are in neither list", async () => {
        const ada = await paidFor(EARLIER);
        const grace = await paidFor(EARLIER);
        await addLedgerRow(ada.subscriptionId, FEB_7, "declined", 5000);
        await addLedgerRow(ada.subscriptionId, WEEK, "declined", 5000);
        await addLedgerRow(ada.subscriptionId, NEXT, "pending", 5000);
        await addLedgerRow(grace.subscriptionId, NEXT, "declined", 5000);
        expect(await repo.skipWeek(ada.subscriptionId, "2027-02-14")).toBe(true);
        const found = await repo.listMemberWeeks(ada.subscriptionId);
        expect({ locked: found.locked, declined: found.declined }).toEqual({ locked: [], declined: [WEEK, FEB_7] });
      });
    });

    // Issue 137: a skip is a ledger row of its own, status `skipped`, read back through listMemberWeeks. The
    // repository checks no cutoff and no listing (the actions do: app/account/weeks/actions.test.ts), only the
    // subscription's ledger rows for the week. A refusal of a week with a pending or declined row is owned here: the
    // account pages read a pending week as Coming still, and a declined one as Card declined (issue 198).
    describe("issue 137 — skipWeek and unskipWeek", () => {
      const skippedOf = async (subscriptionId: string) => (await repo.listMemberWeeks(subscriptionId)).skipped;

      it("AC1: skipWeek stores the subscription's skipped row for the week: true, and the week reads as skipped, not paid", async () => {
        const signup = await paidFor(EARLIER);
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(true);
        expect(await skippedOf(signup.subscriptionId)).toEqual([WEEK]);
        expect((await repo.listMemberWeeks(signup.subscriptionId)).paid).toEqual([{ weekOf: EARLIER, amountCents: 5000, weekCredit: false, options: meal(0, 0) }]);
      });

      it("AC1: each week skipped is a row of its own, and another subscription's row for the week does not stand in the way", async () => {
        const ada = await paidFor(EARLIER);
        const grace = await paidFor(EARLIER);
        await addLedgerRow(grace.subscriptionId, WEEK, "paid", 5000);
        expect(await repo.skipWeek(ada.subscriptionId, WEEK)).toBe(true);
        expect(await repo.skipWeek(ada.subscriptionId, NEXT)).toBe(true);
        const skipped = await skippedOf(ada.subscriptionId);
        expect(skipped).toHaveLength(2);
        expect(skipped).toEqual(expect.arrayContaining([WEEK, NEXT]));
        expect(await skippedOf(grace.subscriptionId)).toEqual([]);
      });

      it.each(["paid", "pending", "declined"] as const)("AC4: skipWeek refuses a week that already has a %s row: false, and nothing is written", async (status) => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, status, 5000);
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(false);
        expect(await skippedOf(signup.subscriptionId)).toEqual([]);
      });

      it("AC4: a second skipWeek for a skipped week is false, and leaves the one skipped row", async () => {
        const signup = await paidFor(EARLIER);
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(true);
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(false);
        expect(await skippedOf(signup.subscriptionId)).toEqual([WEEK]);
      });

      it("AC2: unskipWeek deletes the skipped row: true, the week is no longer skipped, and it can be skipped again", async () => {
        const signup = await paidFor(EARLIER);
        await repo.skipWeek(signup.subscriptionId, WEEK);
        expect(await repo.unskipWeek(signup.subscriptionId, WEEK)).toBe(true);
        expect(await skippedOf(signup.subscriptionId)).toEqual([]);
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(true);
      });

      it("AC2: unskipWeek deletes that subscription's row for that week, and no other", async () => {
        const ada = await paidFor(EARLIER);
        const grace = await paidFor(EARLIER);
        await repo.skipWeek(ada.subscriptionId, WEEK);
        await repo.skipWeek(ada.subscriptionId, NEXT);
        await repo.skipWeek(grace.subscriptionId, WEEK);
        expect(await repo.unskipWeek(ada.subscriptionId, WEEK)).toBe(true);
        expect(await skippedOf(ada.subscriptionId)).toEqual([NEXT]);
        expect(await skippedOf(grace.subscriptionId)).toEqual([WEEK]);
      });

      it.each(["paid", "pending", "declined"] as const)("AC4: unskipWeek leaves a %s row alone: false, and the row is still there", async (status) => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, status, 5000);
        expect(await repo.unskipWeek(signup.subscriptionId, WEEK)).toBe(false);
        // The row stands in the way of a skip, so it is still there.
        expect(await repo.skipWeek(signup.subscriptionId, WEEK)).toBe(false);
      });

      it("AC4: unskipWeek for a week with no ledger row is false", async () => {
        const signup = await paidFor(EARLIER);
        expect(await repo.unskipWeek(signup.subscriptionId, WEEK)).toBe(false);
      });
    });

    // Issue 138: picks are dated sets. The picks for a week are the set with the latest from_week on or before it,
    // read here through listMemberWeeks' paid rows: the one place the rule's edges are tested (the week credit's grant
    // takes one case through it, above). Then switchPicks' own rules, the price among them, read back through
    // findSignupConfirmation: the newest set, its from_week, and the subscription's weekly_cents. The repository
    // checks no cutoff and no switch week (app/account/weeks/actions.test.ts does), so a switch here starts where told.
    describe("issue 138 — dated picks and switchPicks", () => {
      const FEB_7 = "2027-02-07";

      /** A new member's signup for EARLIER at the first size and menu, charged at 5000: the member's id and the subscription's. */
      const subscribed = async (): Promise<{ memberId: string; subscriptionId: string }> => {
        const memberId = (await repo.createMember({ email: `member-${++members}@example.com` })).id;
        const signup = await repo.savePendingSignup({
          memberId,
          productId: product.id,
          choices: choicesOf(picks(0, 0)),
          firstChargeCents: 5000,
          weeklyCents: 5000,
          pickupDate: EARLIER,
          consentText: "I agree to a weekly charge of $50.",
          consentAt: PAID_AT,
        });
        expect(await confirm(signup)).toBe("confirmed");
        return { memberId, subscriptionId: signup.subscriptionId };
      };

      /** Each paid week's set, by week. */
      const paidMeals = async (subscriptionId: string) =>
        Object.fromEntries((await repo.listMemberWeeks(subscriptionId)).paid.map((row) => [row.weekOf, row.options]));

      /** The newest set, the week it starts from, and the weekly price, as the account pages read them. */
      const newest = async (memberId: string) => {
        const found = await repo.findSignupConfirmation(memberId, product.id);
        return found && { options: found.options, optionsFromWeek: found.optionsFromWeek, weeklyCents: found.weeklyCents };
      };

      describe("AC4 — the set in effect for a week", () => {
        it("AC4: a paid week reads the set in effect for it: before the switch week the signup's, on it and after it the new one", async () => {
          const { subscriptionId } = await subscribed();
          for (const week of [WEEK, NEXT, FEB_7]) await addLedgerRow(subscriptionId, week, "paid", 5000);
          await switchTo(subscriptionId, 1, 1, WEEK, 8000);
          expect(await paidMeals(subscriptionId)).toEqual({ [EARLIER]: meal(0, 0), [WEEK]: meal(1, 1), [NEXT]: meal(1, 1), [FEB_7]: meal(1, 1) });
        });

        it("AC4: a week between two sets reads the earlier of them, not the newest", async () => {
          const { subscriptionId } = await subscribed();
          for (const week of [WEEK, NEXT, FEB_7]) await addLedgerRow(subscriptionId, week, "paid", 5000);
          await switchTo(subscriptionId, 1, 0, WEEK, 8000);
          await switchTo(subscriptionId, 1, 1, FEB_7, 8000);
          expect(await paidMeals(subscriptionId)).toEqual({ [EARLIER]: meal(0, 0), [WEEK]: meal(1, 0), [NEXT]: meal(1, 0), [FEB_7]: meal(1, 1) });
        });
      });

      describe("AC1, AC7 — switchPicks", () => {
        it('AC1: switchPicks stores the set from the switch week on and the price given as weekly_cents, and says "switched"; another subscription is untouched', async () => {
          const ada = await subscribed();
          const grace = await subscribed();
          expect(await switchTo(ada.subscriptionId, 1, 1, WEEK, 8000)).toBe("switched");
          expect(await newest(ada.memberId)).toEqual({ options: meal(1, 1), optionsFromWeek: WEEK, weeklyCents: 8000 });
          expect(await newest(grace.memberId)).toEqual({ options: meal(0, 0), optionsFromWeek: EARLIER, weeklyCents: 5000 });
        });

        it("AC7: a switch deletes every set from the switch week on: a later set is replaced, not kept", async () => {
          const { memberId, subscriptionId } = await subscribed();
          await addLedgerRow(subscriptionId, FEB_7, "paid", 8000);
          await switchTo(subscriptionId, 1, 1, FEB_7, 8000);
          expect(await switchTo(subscriptionId, 1, 0, WEEK, 8000)).toBe("switched");
          expect((await paidMeals(subscriptionId))[FEB_7]).toEqual(meal(1, 0));
          expect(await newest(memberId)).toEqual({ options: meal(1, 0), optionsFromWeek: WEEK, weeklyCents: 8000 });
        });

        it("AC7: switching back to the set in effect before the switch week removes the dated set, adding no identical one", async () => {
          const { memberId, subscriptionId } = await subscribed();
          await switchTo(subscriptionId, 1, 1, WEEK, 8000);
          expect(await switchTo(subscriptionId, 0, 0, WEEK, 5000)).toBe("switched");
          expect(await newest(memberId)).toEqual({ options: meal(0, 0), optionsFromWeek: EARLIER, weeklyCents: 5000 });
        });

        it("AC7: a save that deletes a set starting after the switch week is switched, though the switch week's own picks stay the same", async () => {
          const { memberId, subscriptionId } = await subscribed();
          await addLedgerRow(subscriptionId, FEB_7, "paid", 8000);
          await switchTo(subscriptionId, 1, 1, FEB_7, 8000);
          expect(await switchTo(subscriptionId, 0, 0, WEEK, 5000)).toBe("switched");
          expect((await paidMeals(subscriptionId))[FEB_7]).toEqual(meal(0, 0));
          expect(await newest(memberId)).toEqual({ options: meal(0, 0), optionsFromWeek: EARLIER, weeklyCents: 5000 });
        });

        it('AC7: a save whose sets would end as they were, the set in effect at the switch week, writes nothing, weekly_cents included: "unchanged"', async () => {
          const { memberId, subscriptionId } = await subscribed();
          expect(await switchTo(subscriptionId, 0, 0, WEEK, 4200)).toBe("unchanged");
          expect(await newest(memberId)).toEqual({ options: meal(0, 0), optionsFromWeek: EARLIER, weeklyCents: 5000 });
        });

        it('AC7: a save of the set already stored at the switch week writes nothing, weekly_cents included: "unchanged"', async () => {
          const { memberId, subscriptionId } = await subscribed();
          await switchTo(subscriptionId, 1, 1, WEEK, 8000);
          expect(await switchTo(subscriptionId, 1, 1, WEEK, 7000)).toBe("unchanged");
          expect(await newest(memberId)).toEqual({ options: meal(1, 1), optionsFromWeek: WEEK, weeklyCents: 8000 });
        });

        it("AC1: a switch that its withActor rolls back stores nothing: the picks and weekly_cents stay", async () => {
          const { memberId, subscriptionId } = await subscribed();
          const failure = new Error("fn failed after switching");
          await expect(
            repo.withActor({ member: memberId }, async (r) => {
              await r.switchPicks(subscriptionId, choicesOf(picks(1, 1)), WEEK, 8000);
              throw failure;
            }),
          ).rejects.toBe(failure);
          expect(await newest(memberId)).toEqual({ options: meal(0, 0), optionsFromWeek: EARLIER, weeklyCents: 5000 });
        });
      });

      // Issue 219: the set in effect for a week, read for a week with no ledger row, as account home names the next
      // pickup's meal, which can be unpaid. The rule is the one listMemberWeeks reads for a paid week (AC4 above).
      describe("issue 219 — findOptionsForWeek", () => {
        it("AC4 (issue 219): before the switch week the signup's set, on it and after it the new one, each in option-type position order; another subscription's is its own", async () => {
          const ada = await subscribed();
          const grace = await subscribed();
          await switchTo(ada.subscriptionId, 1, 1, FEB_7, 8000);
          expect(await repo.findOptionsForWeek(ada.subscriptionId, WEEK)).toEqual(meal(0, 0));
          expect(await repo.findOptionsForWeek(ada.subscriptionId, FEB_7)).toEqual(meal(1, 1));
          expect(await repo.findOptionsForWeek(ada.subscriptionId, "2027-03-07")).toEqual(meal(1, 1));
          expect(await repo.findOptionsForWeek(grace.subscriptionId, FEB_7)).toEqual(meal(0, 0));
        });

        it("AC4 (issue 219): a week between two sets reads the earlier of them, not the newest", async () => {
          const { subscriptionId } = await subscribed();
          await switchTo(subscriptionId, 1, 0, WEEK, 8000);
          await switchTo(subscriptionId, 1, 1, FEB_7, 8000);
          expect(await repo.findOptionsForWeek(subscriptionId, NEXT)).toEqual(meal(1, 0));
        });

        it("AC4 (issue 219): a week before any set starts reads none; guards the cases above", async () => {
          const { subscriptionId } = await subscribed();
          expect(await repo.findOptionsForWeek(subscriptionId, "2027-01-10")).toEqual([]);
        });
      });

      // Issue 243: the sets in effect for several weeks in one read. The rule's edges are findOptionsForWeek's, above, its
      // one-week case.
      describe("issue 243 — findOptionsForWeeks", () => {
        it("AC9 (issue 243): each week asked for reads the set in effect for it, before and after a switch, in option-type position order; a week before any set starts is absent; another subscription's is its own", async () => {
          const ada = await subscribed();
          const grace = await subscribed();
          await switchTo(ada.subscriptionId, 1, 1, FEB_7, 8000);
          const weeks = ["2027-01-10", EARLIER, WEEK, FEB_7, "2027-03-07"];
          expect(await repo.findOptionsForWeeks(ada.subscriptionId, weeks)).toEqual(
            new Map([
              [EARLIER, meal(0, 0)],
              [WEEK, meal(0, 0)],
              [FEB_7, meal(1, 1)],
              ["2027-03-07", meal(1, 1)],
            ]),
          );
          expect(await repo.findOptionsForWeeks(grace.subscriptionId, [FEB_7])).toEqual(new Map([[FEB_7, meal(0, 0)]]));
        });
      });
    });

    // Issue 139: a cancel touches no ledger row, so a week charged before it is still made; and a refund is owed only
    // for a week credit not spent. What a cancel writes, and refundOwed's other cases, are the signup contract's
    // (src/adapters/signup-contract.ts).
    describe("issue 139 — a cancelled subscription's weeks", () => {
      const CANCELLED_AT = new Date("2027-01-19T15:00:00.000Z");

      const refundOwedOf = async (subscriptionId: string) => (await repo.listSubscribers(product.id)).find((row) => row.subscriptionId === subscriptionId)?.refundOwed;

      it("AC2: a week charged before the cancel stays a paid row, and stays in the week's paid count from listWeekCounts", async () => {
        const signup = await paidFor(EARLIER);
        await addLedgerRow(signup.subscriptionId, WEEK, "paid", 5000);
        await paidFor(WEEK);
        expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
        expect((await repo.listWeekCounts(product.id, WEEK)).get(WEEK)).toEqual({ paid: 2, weekCredits: 0 });
        expect((await repo.listMemberWeeks(signup.subscriptionId)).paid.map((row) => row.weekOf)).toEqual([EARLIER, WEEK]);
      });

      it("AC4: a cancelled subscription whose only week credit the charge run spent owes no refund", async () => {
        const signup = await paidFor(WEEK);
        await close(WEEK);
        // Issue 150: NEXT enrolled spends WEEK's week credit, the subscription's only one, on NEXT's row.
        await repo.enrolWeek(product.id, NEXT, cutoffInstant(product, NEXT), 0);
        expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
        expect(await refundOwedOf(signup.subscriptionId)).toBe(false);
      });

      it("AC4: a cancelled subscription with one week credit spent and one not owes a refund", async () => {
        const signup = await paidFor(WEEK);
        await close(WEEK);
        // Issue 150: NEXT enrolled spends WEEK's week credit on NEXT's row; NEXT then closed grants one for that row, unspent.
        await repo.enrolWeek(product.id, NEXT, cutoffInstant(product, NEXT), 0);
        await close(NEXT);
        expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
        expect(await refundOwedOf(signup.subscriptionId)).toBe(true);
      });
    });

    // Issue 151: who is due a week, as closing it reads them to email each one (docs/SPEC.md §7.2). A `paid` row for
    // the week, whatever the subscription's status, is a week credit; otherwise an active subscription whose first paid
    // week is on or before it, with no `paid` or `skipped` row for it, won't be charged; anything else is not listed.
    // The rule's cases are owned here, on both adapters; the close action takes one of each through it
    // (app/admin/weeks/actions.test.ts). The list's order is not part of the contract, so it is sorted here.
    describe("issue 151 — listWeekDue", () => {
      type Joined = { member: Member; signup: PendingSignup };

      /** A new member in `language` with pending rows for `week` on `on`. */
      const joined = async (week: string, language: Language = "en", on: ProductWithOptions = product): Promise<Joined> => {
        const member = await repo.createMember({ email: `member-${++members}@example.com`, language });
        const signup = await repo.savePendingSignup({
          memberId: member.id,
          productId: on.id,
          choices: choicesOf(picks(0, 0, on), on),
          firstChargeCents: 5000,
          weeklyCents: 5000,
          pickupDate: week,
          consentText: "I agree to a weekly charge of $50.",
          consentAt: PAID_AT,
        });
        return { member, signup };
      };

      /** A new member's active subscription whose first paid week is `week`. */
      const paid = async (week: string, language: Language = "en", on?: ProductWithOptions): Promise<Joined> => {
        const who = await joined(week, language, on);
        expect(await confirm(who.signup)).toBe("confirmed");
        return who;
      };

      const bySubscription = (a: { subscriptionId: string }, b: { subscriptionId: string }) => a.subscriptionId.localeCompare(b.subscriptionId);

      const due = async (week: string = WEEK, of: ProductWithOptions = product): Promise<WeekDue[]> =>
        [...(await repo.listWeekDue(of.id, week, cutoffInstant(of, week)))].sort(bySubscription);

      /** The row expected for `who`: its subscription, its member as created, and the email it gets. */
      const row = (who: Joined, notice: WeekDue["notice"]): WeekDue => ({ subscriptionId: who.signup.subscriptionId, member: who.member, notice });

      describe("AC1, AC5 — a paid row for the week is a week credit", () => {
        it("AC1: a subscription that paid for the week at signup is due a week credit, with its member, saved language included", async () => {
          const ana = await paid(WEEK, "es");
          expect(await due()).toEqual([row(ana, "weekCredit")]);
        });

        it("AC1: a paid row the charge run wrote for the week is a week credit too, read with no close", async () => {
          const grace = await paid(EARLIER);
          await addLedgerRow(grace.signup.subscriptionId, WEEK, "paid", 5000);
          expect(await due()).toEqual([row(grace, "weekCredit")]);
        });

        it("AC5: a cancelled subscription with a paid row for the week is due a week credit", async () => {
          const ada = await paid(WEEK);
          expect(await repo.cancelSubscription(ada.signup.subscriptionId, LATER)).toBe(true);
          expect(await due()).toEqual([row(ada, "weekCredit")]);
        });
      });

      describe("AC2, AC3 — an active subscription with no paid row for the week", () => {
        it("AC2: one whose first paid week is earlier, with no row for this one, won't be charged", async () => {
          const grace = await paid(EARLIER);
          expect(await due()).toEqual([row(grace, "noCharge")]);
        });

        it.each(["declined", "pending"] as const)("AC2: a %s row for the week counts as no paid row: won't be charged", async (status) => {
          const grace = await paid(EARLIER);
          await addLedgerRow(grace.signup.subscriptionId, WEEK, status, 5000);
          expect(await due()).toEqual([row(grace, "noCharge")]);
        });

        // Issue 196: the lock's edges are the charge run contract's; here one locked and one unlocked case.
        it("AC2 (issue 196): one holding a declined row for an earlier week is locked: not listed, so not told it won't be charged; one whose declined row is for a later week still is", async () => {
          const grace = await paid("2027-01-10");
          const ada = await paid("2027-01-10");
          await addLedgerRow(grace.signup.subscriptionId, EARLIER, "declined", 5000);
          await addLedgerRow(ada.signup.subscriptionId, NEXT, "declined", 5000);
          expect(await due()).toEqual([row(ada, "noCharge")]);
        });

        it("AC1, AC2: one list carries both kinds, each subscription with its own notice", async () => {
          const ada = await paid(WEEK);
          const grace = await paid(EARLIER);
          expect(await due()).toEqual([row(ada, "weekCredit"), row(grace, "noCharge")].sort(bySubscription));
        });

        it("AC3: one that skipped the week is not listed, while another that did not still is", async () => {
          const ada = await paid(EARLIER);
          const grace = await paid(EARLIER);
          expect(await repo.skipWeek(ada.signup.subscriptionId, WEEK)).toBe(true);
          expect(await due()).toEqual([row(grace, "noCharge")]);
        });
      });

      describe("AC4 — not due", () => {
        it("AC4: a subscription whose first paid week is after this one is not listed", async () => {
          await paid(NEXT);
          expect(await due()).toEqual([]);
        });

        it("AC4: a pending signup with no paid row is not listed: for the week, its row pending or declined, or for an earlier week", async () => {
          await joined(WEEK);
          const declined = await joined(WEEK);
          await repo.recordSignupDecline(declined.signup.ledgerId);
          await joined(EARLIER);
          expect(await due()).toEqual([]);
        });

        it("AC4: a cancelled subscription with no paid row for the week is not listed", async () => {
          const grace = await paid(EARLIER);
          expect(await repo.cancelSubscription(grace.signup.subscriptionId, LATER)).toBe(true);
          expect(await due()).toEqual([]);
        });

        it("AC4: another product's subscriptions are its own list, not this product's", async () => {
          const crate = await addProduct({ ...BOX, name: "Crate" });
          const ada = await paid(WEEK);
          const crateAda = await paid(WEEK, "en", crate);
          expect(await due()).toEqual([row(ada, "weekCredit")]);
          expect(await due(WEEK, crate)).toEqual([row(crateAda, "weekCredit")]);
        });

        it("AC4: a product id that isn't a UUID gives nothing", async () => {
          await paid(WEEK);
          expect(await repo.listWeekDue("not-a-uuid", WEEK, cutoffInstant(product, WEEK))).toEqual([]);
        });
      });

      describe("AC8 — the list does not depend on the closing", () => {
        it("AC8: it is the same before the week closes, after, and after a reopen and a second close", async () => {
          const ada = await paid(WEEK);
          const grace = await paid(EARLIER);
          const expected = [row(ada, "weekCredit"), row(grace, "noCharge")].sort(bySubscription);
          expect(await due()).toEqual(expected);
          await close(WEEK);
          expect(await due()).toEqual(expected);
          await repo.reopenPickupWeek(product.id, WEEK);
          await close(WEEK, null, LATER);
          expect(await due()).toEqual(expected);
        });
      });

      // Issue 134: the charge run's due predicate, shared, so the week-closed email and the charge cannot disagree. Its
      // other edges are the enrolWeek contract's (src/adapters/charge-run-contract.ts); a cancel before the cutoff is
      // AC4's case above.
      describe("AC13 (issue 134) — due as of the cutoff", () => {
        it("AC13: a subscription cancelled at or after the week's cutoff is due: won't be charged", async () => {
          const grace = await paid(EARLIER);
          expect(await repo.cancelSubscription(grace.signup.subscriptionId, cutoffInstant(product, WEEK))).toBe(true);
          expect(await due()).toEqual([row(grace, "noCharge")]);
        });
      });
    });

    // Issue 151: closePickupWeek says whether this call closed the week, so a stale form reaching the close sends no
    // email; the action's test takes one closed case and one open-with-row case through it. A row whose `closed_at` is
    // null, a moved or a noted week, is open.
    describe("issue 151 — closePickupWeek's answer", () => {
      it("AC7: true when it closes a week with no row", async () => {
        expect(await close(WEEK)).toBe(true);
      });

      it.each([
        ["moved", { firstDay: "2027-01-23", lastDay: "2027-01-24", note: null }],
        ["noted", { firstDay: null, lastDay: null, note: "Heads up" }],
      ] as const)("AC7: true for a week whose row has closed_at null, a %s week, which it closes", async (_what, over) => {
        await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, ...over });
        expect(await close(WEEK)).toBe(true);
        expect((await changedWeek())?.closedAt).toEqual(CLOSED_AT);
      });

      it("AC7: false for a week already closed, which keeps its first closing time", async () => {
        expect(await close(WEEK, "Kitchen flooded", CLOSED_AT)).toBe(true);
        expect(await close(WEEK, "Kitchen flooded", LATER)).toBe(false);
        expect((await changedWeek())?.closedAt).toEqual(CLOSED_AT);
      });

      it("AC8: true again for a week reopened and closed again", async () => {
        await close(WEEK);
        await repo.reopenPickupWeek(product.id, WEEK);
        expect(await close(WEEK, null, LATER)).toBe(true);
      });
    });

    // Issue 134: the charge run confirms a row whose subscription is active or cancelled; only a pending subscription
    // (a signup) turns active. The charge run takes one case through it (src/charge-run.test.ts).
    describe("AC6 (issue 134) — confirmSignupRows keeps a subscription that is not pending", () => {
      const CANCELLED_AT = new Date("2027-01-19T15:00:00.000Z");
      const CONFIRMED_AT = new Date("2027-01-19T16:00:00.000Z");

      it("AC6: a paid row on a cancelled subscription is confirmed, and the subscription stays cancelled with its cancel time", async () => {
        const memberId = (await repo.createMember({ email: `member-${++members}@example.com` })).id;
        const signup = await repo.savePendingSignup({
          memberId,
          productId: product.id,
          choices: choicesOf(picks(0, 0)),
          firstChargeCents: 5000,
          weeklyCents: 5000,
          pickupDate: EARLIER,
          consentText: "I agree to a weekly charge of $50.",
          consentAt: PAID_AT,
        });
        expect(await confirm(signup)).toBe("confirmed");
        const ledgerId = await addLedgerRow(signup.subscriptionId, WEEK, "pending", 5000);
        expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
        expect(await repo.confirmSignupRows(ledgerId, `PAYMENT_${ledgerId}`, 5000, CONFIRMED_AT)).toBe("confirmed");
        expect((await repo.listMemberWeeks(signup.subscriptionId)).paid.map((row) => row.weekOf).sort()).toEqual([EARLIER, WEEK]);
        expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({
          subscriptionId: signup.subscriptionId,
          status: "cancelled",
          cancelledAt: CANCELLED_AT,
        });
      });
    });
  });
}
