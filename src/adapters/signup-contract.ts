/**
 * The signup repository contract, run against both adapters like `runRepositoryContract` (DEC-010).
 *
 * `runSignupContract` is issue 56's repository methods. A signup needs a product with options, so it
 * takes `addProduct` as `runProductContract` does, and the adapters' product test files call it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { AccountDetails } from "../create-account.js";
import { clevelandDate, type ChangedWeek } from "../pickup-week.js";
import type { Card } from "../ports/payments.js";
import type { PendingSignup, PendingSignupInput, Repository } from "../ports/repository.js";
import type { ProductInput, ProductWithOptions } from "../products.js";
import { BOX, UNKNOWN_UUID, UUID } from "./contract-helpers.js";

/** The card Square saved, as the confirm is given it (issue 254): `id` is what the row holds. */
const cardOf = (id: string): Card => ({ id, brand: "VISA", last4: "1111", expMonth: 12, expYear: 2030 });

export function runSignupContract(
  name: string,
  make: () => Promise<Repository>,
  addProduct: (input: ProductInput) => Promise<ProductWithOptions>,
  /** Issue 194: marks the subscription comped, as `db:comp` sets `subscriptions.comped`, on the repository last built. */
  markComped: (subscriptionId: string) => void | Promise<void>,
  /**
   * Issue 194: a repository built with these options; `addProduct` and `markComped` then act on it. Only the cap's AC6
   * cases (issue 194) use it.
   */
  makeWithOptions: (options: { compsCountTowardCap: boolean }) => Promise<Repository>,
  reset?: () => Promise<void>,
): void {
  describe(`Signup repository contract — ${name}`, () => {
    const CONSENT_AT = new Date("2026-11-06T15:00:00.000Z");
    const PAID_AT = new Date("2026-11-06T15:00:05.000Z");
    /** When a charge is sent: what the start is given and the row keeps while no answer is recorded. */
    const SENT_AT = new Date("2026-11-06T15:00:02.000Z");
    /** A later moment, for a second start. */
    const LATER_AT = new Date("2026-11-06T15:20:00.000Z");

    let repo: Repository;
    let product: ProductWithOptions;
    let memberId: string;

    beforeEach(async () => {
      if (reset) await reset();
      repo = await make();
      product = await addProduct(BOX);
      memberId = (await repo.createMember({ email: "ada@example.com" })).id;
    });

    /** The option at `size` and `menu`: a type or option the product lacks gives an id that matches nothing. */
    const picks = (size: number, menu: number): Record<string, string> => {
      const [sizes, menus] = product.optionTypes;
      return {
        [sizes?.id ?? "no size type"]: sizes?.options[size]?.id ?? "no such size",
        [menus?.id ?? "no menu type"]: menus?.options[menu]?.id ?? "no such menu",
      };
    };

    const input = (over: Partial<PendingSignupInput> = {}): PendingSignupInput => ({
      memberId,
      productId: product.id,
      choices: picks(0, 0),
      firstChargeCents: 5000,
      weeklyCents: 5000,
      pickupDate: "2027-01-03",
      consentText: "I agree to a weekly charge of $50.",
      consentAt: CONSENT_AT,
      ...over,
    });

    const pending = () => repo.findPendingSignup(memberId, product.id);

    /** Compares option ids whatever order an adapter reads them in. */
    const sorted = (ids: readonly string[] | undefined) => [...(ids ?? [])].sort();

    /** What the rows came to; an empty id here means the write that made them did nothing. */
    const saved = async (over: Partial<PendingSignupInput> = {}): Promise<PendingSignup> => {
      const signup = await repo.savePendingSignup(input(over));
      expect(signup.ledgerId).not.toBe("");
      return signup;
    };

    describe("AC6 — a member's Square customer", () => {
      it("AC6: a new member has none", async () => {
        expect((await repo.findMemberById(memberId))?.squareCustomerId).toBeNull();
      });

      it("AC6: setMemberSquareCustomer stores it, found by id and by email", async () => {
        await repo.setMemberSquareCustomer(memberId, "CUSTOMER_1");
        expect((await repo.findMemberById(memberId))?.squareCustomerId).toBe("CUSTOMER_1");
        expect((await repo.findMemberByEmail("ada@example.com"))?.squareCustomerId).toBe("CUSTOMER_1");
      });

      it("AC6: it stores it on that member and no other", async () => {
        const grace = await repo.createMember({ email: "grace@example.com" });
        await repo.setMemberSquareCustomer(memberId, "CUSTOMER_1");
        expect((await repo.findMemberById(memberId))?.squareCustomerId).toBe("CUSTOMER_1");
        expect((await repo.findMemberById(grace.id))?.squareCustomerId).toBeNull();
      });

      it("AC6: it rolls back with its withActor", async () => {
        const failure = new Error("fn failed after storing the customer");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            await r.setMemberSquareCustomer(memberId, "CUSTOMER_1");
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect((await repo.findMemberById(memberId))?.squareCustomerId).toBeNull();
      });
    });

    describe("AC7 — the pending rows", () => {
      it("AC7: with none saved, findPendingSignup is null", async () => {
        const grace = await repo.createMember({ email: "grace@example.com" });
        await saved();
        expect(await repo.findPendingSignup(grace.id, product.id)).toBeNull();
        expect(await pending()).not.toBeNull();
      });

      it("AC7: savePendingSignup creates a pending subscription and a pending ledger row, attempt 1, with no card", async () => {
        const signup = await repo.savePendingSignup(input({ choices: picks(1, 1), firstChargeCents: 8000, weeklyCents: 8000 }));
        expect(signup).toMatchObject({
          subscriptionId: expect.stringMatching(UUID),
          ledgerId: expect.stringMatching(UUID),
          ledgerStatus: "pending",
          attempt: 1,
          squareCardId: null,
          chargeSentAt: null,
          amountCents: 8000,
          weeklyCents: 8000,
          pickupDate: "2027-01-03",
        });
        expect(signup.createdAt).toBeInstanceOf(Date);
        expect(sorted(signup.optionIds)).toEqual(sorted(Object.values(picks(1, 1))));
      });

      it("AC7: findPendingSignup reads back what savePendingSignup returned", async () => {
        const signup = await saved();
        const found = await pending();
        expect({ ...found, optionIds: sorted(found?.optionIds) }).toEqual({ ...signup, optionIds: sorted(signup.optionIds) });
      });

      it("AC7: startSignupCharge stores the moment the charge is sent on the row", async () => {
        const signup = await saved();
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        expect(await pending()).toMatchObject({ chargeSentAt: SENT_AT, squareCardId: null });
      });

      it("AC7: a save that a withActor rolls back leaves no row", async () => {
        const failure = new Error("fn failed after saving");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            expect((await r.savePendingSignup(input())).ledgerId).not.toBe("");
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await pending()).toBeNull();
      });

      it("AC7: a save that a withActor commits is there afterwards", async () => {
        await repo.withActor({ member: memberId }, (r) => r.savePendingSignup(input()));
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", attempt: 1 });
      });

      it("AC7: a start that a withActor rolls back is not stored", async () => {
        const signup = await saved();
        const failure = new Error("fn failed after the start");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            expect(await r.startSignupCharge(signup.subscriptionId, SENT_AT)).not.toBeNull();
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await pending()).toMatchObject({ subscriptionId: signup.subscriptionId, chargeSentAt: null });
      });
    });

    // Issue 297, AC2: a pending signup's reads carry its picks for its row's week, named, in option-type order, for the
    // first charge's Square line. The edges of "in effect for a week" are findOptionsForWeek's
    // (src/adapters/week-credit-contract.ts); each read here takes one case.
    describe("AC2 (issue 297) — the picks on a pending signup", () => {
      /** The picks at `size` and `menu`, named, in option-type order. */
      const named = (size: number, menu: number): { typeName: string; optionName: string }[] => {
        const [sizes, menus] = product.optionTypes;
        return [
          { typeName: sizes?.name ?? "no size type", optionName: sizes?.options[size]?.name ?? "no such size" },
          { typeName: menus?.name ?? "no menu type", optionName: menus?.options[menu]?.name ?? "no such menu" },
        ];
      };

      it("AC2: savePendingSignup gives back its row with the picks named, in option-type order, whatever order the choices came in", async () => {
        const [sizes, menus] = product.optionTypes;
        const choices = {
          [menus?.id ?? "no menu type"]: menus?.options[1]?.id ?? "no such menu",
          [sizes?.id ?? "no size type"]: sizes?.options[1]?.id ?? "no such size",
        };
        expect((await saved({ choices, firstChargeCents: 8000, weeklyCents: 8000 })).options).toEqual(named(1, 1));
      });

      it("AC2: findPendingSignup gives its row the picks in effect for the row's week, not a set that starts later", async () => {
        const signup = await saved({ choices: picks(0, 0) });
        expect(await repo.switchPicks(signup.subscriptionId, picks(1, 1), "2027-01-24", 8000)).toBe("switched");
        expect((await pending())?.options).toEqual(named(0, 0));
      });
    });

    describe("AC8 — confirming", () => {
      it('AC8: confirmSignupRows returns "confirmed", then "already"', async () => {
        const signup = await saved();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("confirmed");
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("already");
      });

      it("AC8: a confirmed signup is active and no longer pending", async () => {
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
        expect(await pending()).toBeNull();
      });

      it("AC8: a confirm that a withActor rolls back leaves the signup pending", async () => {
        const signup = await saved();
        const failure = new Error("fn failed after confirming");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            expect(await r.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("confirmed");
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await repo.findActiveSubscription(memberId, product.id)).toBeNull();
        expect(await pending()).toMatchObject({ subscriptionId: signup.subscriptionId, ledgerStatus: "pending" });
      });
    });

    // Issue 254: the card is written by the confirm, in the write that turns the rows paid, and only by a confirm that did.
    // Which closed weeks' declined rows go with it is src/adapters/charge-run-contract.ts's.
    describe("AC3 (issue 254) — a confirm with a card", () => {
      const CARD_ON_FILE = { brand: "VISA", last4: "1111" };
      const onFile = (signup: PendingSignup) => repo.findSubscriptionCard(signup.subscriptionId);
      const out = async (): Promise<PendingSignup> => {
        const signup = await saved();
        expect(await repo.startSignupCharge(signup.subscriptionId, SENT_AT)).toEqual({ amountCents: 5000, attempt: 1 });
        return signup;
      };

      it("AC3 (issue 254): a confirm with a card turns the signup active with the card on file", async () => {
        const signup = await out();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT, cardOf("ccof:card-1"))).toBe("confirmed");
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
        expect(await onFile(signup)).toEqual(CARD_ON_FILE);
      });

      it("AC4 (issue 254): a confirm with none turns the signup active with no card on file", async () => {
        const signup = await out();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT)).toBe("confirmed");
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
        expect(await onFile(signup)).toBeNull();
      });

      it('AC3 (issue 254): a "mismatch" writes no card, and the row stays pending with its charge out', async () => {
        const signup = await out();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 7000, PAID_AT, cardOf("ccof:card-1"))).toBe("mismatch");
        expect(await onFile(signup)).toBeNull();
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", chargeSentAt: SENT_AT });
      });

      it('AC3 (issue 254): an "already" writes no card: the one on file stays', async () => {
        const signup = await out();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT, cardOf("ccof:card-1"));
        const late = { ...cardOf("ccof:card-2"), brand: "AMEX", last4: "0005" };
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT, late)).toBe("already");
        expect(await onFile(signup)).toEqual(CARD_ON_FILE);
      });

      it("AC3 (issue 254): a confirm with a card that its withActor rolls back writes no card", async () => {
        const signup = await out();
        const failure = new Error("fn failed after confirming");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            expect(await r.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT, cardOf("ccof:card-1"))).toBe("confirmed");
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await onFile(signup)).toBeNull();
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", chargeSentAt: SENT_AT });
      });

      it("AC5 (issue 254): after recordSignupDecline no charge is out on the row", async () => {
        const signup = await out();
        expect((await pending())?.chargeSentAt).toEqual(SENT_AT);
        expect(await repo.recordSignupDecline(signup.ledgerId)).toBe(true);
        expect(await pending()).toMatchObject({ ledgerStatus: "declined", attempt: 1, chargeSentAt: null });
      });

      it("AC21 (issue 254): abandonCharge on a pending signup's row is pending: no charge out, the next attempt, no spot held", async () => {
        const signup = await out();
        expect(await repo.countHeldSpots(product.id)).toBe(1);
        expect(await repo.abandonCharge(signup.ledgerId, SENT_AT)).toBe("pending");
        expect(await pending()).toMatchObject({ ledgerId: signup.ledgerId, ledgerStatus: "pending", attempt: 2, chargeSentAt: null });
        expect(await repo.countHeldSpots(product.id)).toBe(0);
      });

      it("AC21 (issue 254): an abandoned row takes the next save on its new attempt and starts its charge on it", async () => {
        const signup = await out();
        await repo.abandonCharge(signup.ledgerId, SENT_AT);
        expect(await saved({ firstChargeCents: 8000, weeklyCents: 8000 })).toMatchObject({ ledgerId: signup.ledgerId, ledgerStatus: "pending", attempt: 2 });
        expect(await repo.startSignupCharge(signup.subscriptionId, LATER_AT)).toEqual({ amountCents: 8000, attempt: 2 });
      });

      it("AC21 (issue 254): abandonCharge with another charge's moment is null, and the charge stays out", async () => {
        const signup = await out();
        for (const other of [LATER_AT, new Date(SENT_AT.getTime() - 1)]) expect(await repo.abandonCharge(signup.ledgerId, other)).toBeNull();
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", attempt: 1, chargeSentAt: SENT_AT });
        expect(await repo.abandonCharge(signup.ledgerId, SENT_AT)).toBe("pending");
      });

      it("AC21 (issue 254): abandonCharge is null, writing nothing, on a row with no charge out, a declined row, a paid row, an unknown id and a string that isn't a UUID", async () => {
        const signup = await saved();
        expect(await repo.abandonCharge(signup.ledgerId, SENT_AT)).toBeNull();
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", attempt: 1 });
        expect(await repo.startSignupCharge(signup.subscriptionId, SENT_AT)).not.toBeNull();
        await repo.recordSignupDecline(signup.ledgerId);
        expect(await repo.abandonCharge(signup.ledgerId, SENT_AT)).toBeNull();
        expect(await pending()).toMatchObject({ ledgerStatus: "declined", attempt: 1 });
        await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT);
        for (const id of [signup.ledgerId, "00000000-0000-4000-8000-000000000000", "not-a-uuid"]) expect(await repo.abandonCharge(id, SENT_AT)).toBeNull();
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
      });
    });

    // Issue 254: the three writes that name the charge they mean by its attempt and the moment it was sent, each written only
    // when both are still the row's. What a submit does with the answers is src/ledger-charge.test.ts's; a card update's
    // declined row takes one case of each in src/adapters/charge-run-contract.ts, and two at once are Postgres's
    // (src/adapters/postgres-product.test.ts).
    describe("AC7, AC8, AC21 (issue 254) — a charge taken over, restarted and put back", () => {
      const ms = (at: Date, by: number): Date => new Date(at.getTime() + by);

      /** Ada's signup, its charge sent at SENT_AT. */
      const out = async (): Promise<PendingSignup> => {
        const signup = await saved();
        expect(await repo.startSignupCharge(signup.subscriptionId, SENT_AT)).toEqual({ amountCents: 5000, attempt: 1 });
        return signup;
      };
      const charge = async () => {
        const row = await pending();
        return row && [row.ledgerStatus, row.attempt, row.chargeSentAt];
      };

      /** Each way a write can name a charge that is not the row's, over a row whose charge is out at attempt 1 since SENT_AT. */
      const NOT_THE_CHARGE: [string, (ledgerId: string) => [string, number, Date]][] = [
        ["another moment", (id) => [id, 1, ms(SENT_AT, 1)]],
        ["another attempt", (id) => [id, 2, SENT_AT]],
        ["an unknown id", () => [UNKNOWN_UUID, 1, SENT_AT]],
        ["an id that isn't a UUID", () => ["not-a-uuid", 1, SENT_AT]],
      ];
      /** Each way the row can have no charge out, left by `from` on Ada's row once its charge was out. */
      const ENDED: [string, (signup: PendingSignup) => Promise<unknown>][] = [
        ["declined", (signup) => repo.recordSignupDecline(signup.ledgerId)],
        ["paid", (signup) => repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 5000, PAID_AT)],
        ["abandoned", (signup) => repo.abandonCharge(signup.ledgerId, SENT_AT)],
      ];

      describe("markChargeSent", () => {
        it("AC7: on the row's charge it writes the moment and gives it back; the attempt stays, and the spot is held", async () => {
          const signup = await out();
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual(LATER_AT);
          expect(await charge()).toEqual(["pending", 1, LATER_AT]);
          expect(await repo.countHeldSpots(product.id)).toBe(1);
        });

        it.each([
          ["the same moment", 0],
          ["an earlier moment", -60_000],
          ["the moment a millisecond on", 1],
        ])("AC7: given %s, it writes a millisecond after the one it replaces: a moment written is always later", async (_what, by) => {
          const signup = await out();
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, ms(SENT_AT, by))).toEqual(ms(SENT_AT, 1));
          expect(await charge()).toEqual(["pending", 1, ms(SENT_AT, 1)]);
        });

        it.each(NOT_THE_CHARGE)("AC7: with %s it is null, and writes nothing", async (_what, named) => {
          const signup = await out();
          expect(await repo.markChargeSent(...named(signup.ledgerId), LATER_AT)).toBeNull();
          expect(await charge()).toEqual(["pending", 1, SENT_AT]);
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual(LATER_AT);
        });

        it.each(ENDED)("AC7: on a row %s since it is null, and writes nothing", async (_how, end) => {
          const signup = await out();
          await end(signup);
          const left = await charge();
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toBeNull();
          expect(await charge()).toEqual(left);
        });

        it("AC7: of two submits that read the same moment, one writes it and the other is null", async () => {
          const signup = await out();
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual(LATER_AT);
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, ms(LATER_AT, 1000))).toBeNull();
          expect(await charge()).toEqual(["pending", 1, LATER_AT]);
        });

        it("AC7: a mark that its withActor rolls back is not written", async () => {
          const signup = await out();
          const failure = new Error("fn failed after the mark");
          await expect(
            repo.withActor({ member: memberId }, async (r) => {
              expect(await r.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual(LATER_AT);
              throw failure;
            }),
          ).rejects.toBe(failure);
          expect(await charge()).toEqual(["pending", 1, SENT_AT]);
        });
      });

      describe("restartCharge", () => {
        it("AC8: on the row's charge the attempt is one higher and the charge is out since the moment given, which it gives back; the spot is held", async () => {
          const signup = await out();
          expect(await repo.restartCharge(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual({ attempt: 2, sentAt: LATER_AT });
          expect(await charge()).toEqual(["pending", 2, LATER_AT]);
          expect(await repo.countHeldSpots(product.id)).toBe(1);
        });

        it.each([0, -60_000])("AC8: given a moment %i ms from the one it replaces, it writes a later one", async (by) => {
          const signup = await out();
          const restarted = await repo.restartCharge(signup.ledgerId, 1, SENT_AT, ms(SENT_AT, by));
          expect(restarted?.sentAt.getTime() ?? 0).toBeGreaterThan(SENT_AT.getTime());
          expect(await charge()).toEqual(["pending", 2, restarted?.sentAt]);
        });

        it.each(NOT_THE_CHARGE)("AC8: with %s it is null, and writes nothing", async (_what, named) => {
          const signup = await out();
          expect(await repo.restartCharge(...named(signup.ledgerId), LATER_AT)).toBeNull();
          expect(await charge()).toEqual(["pending", 1, SENT_AT]);
          expect(await repo.restartCharge(signup.ledgerId, 1, SENT_AT, LATER_AT)).not.toBeNull();
        });

        it.each(ENDED)("AC8: on a row %s since it is null, and writes nothing", async (_how, end) => {
          const signup = await out();
          await end(signup);
          const left = await charge();
          expect(await repo.restartCharge(signup.ledgerId, 1, SENT_AT, LATER_AT)).toBeNull();
          expect(await charge()).toEqual(left);
        });
      });

      describe("restoreChargeSent", () => {
        it("AC8: on the charge a submit marked it is true, and the moment it replaced is back at the same attempt", async () => {
          const signup = await out();
          expect(await repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual(LATER_AT);
          expect(await repo.restoreChargeSent(signup.ledgerId, 1, LATER_AT, SENT_AT)).toBe(true);
          expect(await charge()).toEqual(["pending", 1, SENT_AT]);
        });

        it.each(NOT_THE_CHARGE)("AC8: with %s it is false, and writes nothing", async (_what, named) => {
          const signup = await out();
          expect(await repo.restoreChargeSent(...named(signup.ledgerId), LATER_AT)).toBe(false);
          expect(await charge()).toEqual(["pending", 1, SENT_AT]);
          expect(await repo.restoreChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toBe(true);
        });

        it.each(ENDED)("AC8: on a row %s since it is false, and writes nothing", async (_how, end) => {
          const signup = await out();
          await end(signup);
          const left = await charge();
          expect(await repo.restoreChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT)).toBe(false);
          expect(await charge()).toEqual(left);
        });
      });

      describe("recordSignupDecline with an attempt", () => {
        it("AC5: at the row's attempt it is true: declined, no charge out", async () => {
          const signup = await out();
          expect(await repo.recordSignupDecline(signup.ledgerId, 1)).toBe(true);
          expect(await charge()).toEqual(["declined", 1, null]);
        });

        it("AC5: at an attempt the row has left it is false: the newer charge stays out", async () => {
          const signup = await out();
          expect(await repo.restartCharge(signup.ledgerId, 1, SENT_AT, LATER_AT)).toEqual({ attempt: 2, sentAt: LATER_AT });
          expect(await repo.recordSignupDecline(signup.ledgerId, 1)).toBe(false);
          expect(await charge()).toEqual(["pending", 2, LATER_AT]);
          expect(await repo.recordSignupDecline(signup.ledgerId, 2)).toBe(true);
        });
      });
    });

    // Issue 254: whether account home and Upcoming weeks ask for a card; the pages take one present and one absent case.
    // A card whose brand and last four are not stored is Postgres's (src/adapters/postgres-product.test.ts).
    describe("AC17 (issue 254) — findMemberSubscription's needsCard", () => {
      const confirmed = async (card?: Card): Promise<PendingSignup> => {
        const signup = await saved();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT, card)).toBe("confirmed");
        return signup;
      };
      const needsCard = async () => (await repo.findMemberSubscription(memberId, product.id))?.needsCard;

      it("AC17: an active subscription with no card on file needs one", async () => {
        await confirmed();
        expect(await needsCard()).toBe(true);
      });

      it("AC17: an active subscription with a card on file does not", async () => {
        await confirmed(cardOf("ccof:card-1"));
        expect(await needsCard()).toBe(false);
      });

      it("AC17: a comped subscription with no card does not", async () => {
        const signup = await confirmed();
        await markComped(signup.subscriptionId);
        expect(await needsCard()).toBe(false);
      });

      it("AC17: a cancelled subscription with no card does not", async () => {
        const signup = await confirmed();
        await repo.cancelSubscription(signup.subscriptionId, PAID_AT);
        expect(await needsCard()).toBe(false);
      });
    });

    describe("AC5 — findActiveSubscription", () => {
      it("AC5: a pending signup is not active, and a member with none has none", async () => {
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        const grace = await repo.createMember({ email: "grace@example.com" });
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
        expect(await repo.findActiveSubscription(grace.id, product.id)).toBeNull();
        await repo.savePendingSignup(input({ memberId: grace.id }));
        expect(await repo.findActiveSubscription(grace.id, product.id)).toBeNull();
      });

      it("AC5: an active subscription to another product does not count", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
        expect(await repo.findActiveSubscription(memberId, crate.id)).toBeNull();
      });
    });

    describe("AC9 — a decline, and the next attempt", () => {
      it("AC9: recordSignupDecline moves the ledger row to declined, on attempt 1 still; the subscription stays pending", async () => {
        const signup = await saved();
        await repo.recordSignupDecline(signup.ledgerId);
        expect(await pending()).toMatchObject({ subscriptionId: signup.subscriptionId, ledgerStatus: "declined", attempt: 1 });
        expect(await repo.findActiveSubscription(memberId, product.id)).toBeNull();
      });

      it("AC9: a decline that a withActor rolls back leaves the row pending", async () => {
        const signup = await saved();
        const failure = new Error("fn failed after the decline");
        await expect(
          repo.withActor({ member: memberId }, async (r) => {
            await r.recordSignupDecline(signup.ledgerId);
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await pending()).toMatchObject({ ledgerStatus: "pending" });
      });

      it("AC9: a save after a decline is a new attempt on the same rows: back to pending, attempt 2, no charge out", async () => {
        const first = await saved();
        await repo.startSignupCharge(first.subscriptionId, SENT_AT);
        await repo.recordSignupDecline(first.ledgerId);
        const second = await saved();
        expect(second).toMatchObject({
          subscriptionId: first.subscriptionId,
          ledgerId: first.ledgerId,
          ledgerStatus: "pending",
          attempt: 2,
          chargeSentAt: null,
        });
        expect(await pending()).toMatchObject({ ledgerStatus: "pending", attempt: 2, chargeSentAt: null });
      });

      it("AC9: it rewrites the options, the amounts and the pickup date from the new submit", async () => {
        const first = await saved();
        await repo.recordSignupDecline(first.ledgerId);
        await saved({ choices: picks(1, 1), firstChargeCents: 8000, weeklyCents: 8000, pickupDate: "2027-01-10" });
        const found = await pending();
        expect(found).toMatchObject({ amountCents: 8000, weeklyCents: 8000, pickupDate: "2027-01-10" });
        expect(sorted(found?.optionIds)).toEqual(sorted(Object.values(picks(1, 1))));
      });

      it("AC10: it leaves createdAt alone, the timestamp the payment lookup starts from", async () => {
        const first = await saved();
        await repo.recordSignupDecline(first.ledgerId);
        const second = await saved({ consentAt: PAID_AT });
        expect(second.createdAt).toEqual(first.createdAt);
      });

      it("AC9: a third attempt after a second decline is attempt 3", async () => {
        const first = await saved();
        await repo.recordSignupDecline(first.ledgerId);
        await saved();
        await repo.recordSignupDecline(first.ledgerId);
        expect((await saved()).attempt).toBe(3);
      });
    });

    describe("AC10a — a resubmit after an error", () => {
      it("AC10a: a save over a pending row rewrites it and keeps the attempt", async () => {
        const first = await saved();
        const second = await saved({ choices: picks(1, 0), firstChargeCents: 8000, weeklyCents: 8000 });
        expect(second).toMatchObject({
          subscriptionId: first.subscriptionId,
          ledgerId: first.ledgerId,
          ledgerStatus: "pending",
          attempt: 1,
          amountCents: 8000,
          weeklyCents: 8000,
        });
        expect(sorted(second.optionIds)).toEqual(sorted(Object.values(picks(1, 0))));
      });
    });

    describe("AC13 — findSignupConfirmation", () => {
      it("AC13: it gives the pickup date, the amounts and each picked option's type and name, in the product's order", async () => {
        const signup = await saved({ choices: picks(1, 1), firstChargeCents: 7000, weeklyCents: 8000 });
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await repo.findSignupConfirmation(memberId, product.id)).toEqual({
          subscriptionId: signup.subscriptionId,
          pickupDate: "2027-01-03",
          firstDay: "2027-01-03",
          lastDay: "2027-01-04",
          moved: false,
          firstChargeCents: 7000,
          weeklyCents: 8000,
          chargedDate: "2026-11-06",
          options: [
            { typeName: "How many people?", optionName: "3–4 people" },
            { typeName: "Which menu?", optionName: "Vegan" },
          ],
          optionsFromWeek: "2027-01-03",
          choices: picks(1, 1),
        });
      });

      it("AC13: a pending signup has no confirmation", async () => {
        const signup = await saved();
        const grace = await repo.createMember({ email: "grace@example.com" });
        await repo.savePendingSignup(input({ memberId: grace.id }));
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await repo.findSignupConfirmation(memberId, product.id)).not.toBeNull();
        expect(await repo.findSignupConfirmation(grace.id, product.id)).toBeNull();
      });

      it("AC13: a box for another product is not this product's confirmation", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        const choices = Object.fromEntries(crate.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
        const signup = await saved({ productId: crate.id, choices });
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await repo.findSignupConfirmation(memberId, product.id)).toBeNull();
        expect(await repo.findSignupConfirmation(memberId, crate.id)).toMatchObject({ firstChargeCents: 5000 });
      });

      // Issue 101, AC11: the receipt's "Charged {date}" is the day the first charge was paid, on Cleveland's clock.
      it.each([
        ["at 22:30 on November 7 in Cleveland, already November 8 in UTC", "2026-11-08T03:30:00.000Z", "2026-11-07"],
        ["at 23:30 on June 30 in Cleveland, summer time, already July 1 in UTC", "2026-07-01T03:30:00.000Z", "2026-06-30"],
      ])("AC11 (issue 101): chargedDate is the day the first charge was paid, YYYY-MM-DD in Cleveland: paid %s", async (_when, paidAt, chargedDate) => {
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, new Date(paidAt));
        expect((await repo.findSignupConfirmation(memberId, product.id))?.chargedDate).toBe(chargedDate);
      });
    });

    // Issue 133: the weeks an admin changed. BOX's cutoff is Monday, so each moved first_day here is after the
    // Monday before its week, as pickup_weeks requires (db/pickup-weeks.test.ts).
    describe("issue 133 — pickup weeks", () => {
      const CLOSED_AT = new Date("2026-11-01T12:00:00.000Z");
      const closed = (weekOf: string, note: string | null = "Farm closed"): ChangedWeek => ({
        weekOf,
        closedAt: CLOSED_AT,
        note,
        firstDay: null,
        lastDay: null,
      });
      const moved = (weekOf: string, firstDay: string, lastDay: string): ChangedWeek => ({
        weekOf,
        closedAt: null,
        note: "Moved for the holiday",
        firstDay,
        lastDay,
      });

      const confirmed = async () => {
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
      };

      it("AC1: listChangedWeeks reads back a saved week, whole", async () => {
        await repo.savePickupWeek(product.id, closed("2027-01-03"));
        expect(await repo.listChangedWeeks(product.id, "2027-01-03")).toEqual([closed("2027-01-03")]);
      });

      it("AC1: it gives the product's weeks from the date on, ordered by week, and no other product's", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        await repo.savePickupWeek(product.id, closed("2027-01-17"));
        await repo.savePickupWeek(product.id, closed("2026-12-27"));
        await repo.savePickupWeek(product.id, moved("2027-01-10", "2027-01-09", "2027-01-10"));
        await repo.savePickupWeek(product.id, closed("2027-01-03", null));
        await repo.savePickupWeek(crate.id, closed("2027-01-24"));
        expect(await repo.listChangedWeeks(product.id, "2027-01-03")).toEqual([
          closed("2027-01-03", null),
          moved("2027-01-10", "2027-01-09", "2027-01-10"),
          closed("2027-01-17"),
        ]);
      });

      it("AC1: a second save of the same week replaces every column: closedAt null reopens it and note null clears it", async () => {
        await repo.savePickupWeek(product.id, closed("2027-01-03"));
        const reopened: ChangedWeek = { weekOf: "2027-01-03", closedAt: null, note: null, firstDay: "2027-01-02", lastDay: "2027-01-03" };
        await repo.savePickupWeek(product.id, reopened);
        expect(await repo.listChangedWeeks(product.id, "2027-01-03")).toEqual([reopened]);
      });

      it("AC4: a week moved after the signup reads with its moved days; pickupDate stays its Sunday", async () => {
        await confirmed();
        await repo.savePickupWeek(product.id, moved("2027-01-03", "2027-01-02", "2027-01-03"));
        expect(await repo.findSignupConfirmation(memberId, product.id)).toMatchObject({
          pickupDate: "2027-01-03",
          firstDay: "2027-01-02",
          lastDay: "2027-01-03",
        });
      });

      it("AC4: another product's change to the same week does not move this product's", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        await confirmed();
        await repo.savePickupWeek(crate.id, moved("2027-01-03", "2027-01-02", "2027-01-02"));
        expect(await repo.findSignupConfirmation(memberId, product.id)).toMatchObject({ firstDay: "2027-01-03", lastDay: "2027-01-04" });
      });
    });

    // Issue 283: a product picked up the Thursday before its week's Sunday. Its week of June 13 is Thursday, June 10 alone;
    // its cutoff is the Monday before, June 7, so a move to Friday the 11th is after it, as pickup_weeks requires.
    describe("AC6 (issue 283) — findSignupConfirmation reads the product's pickup days", () => {
      const JUNE_13 = "2027-06-13";

      /** Ada's signup to the Thursday product for the week of June 13, charged; the product. */
      const confirmedThursday = async (): Promise<ProductWithOptions> => {
        const thursday = await addProduct({ ...BOX, name: "Thursday", firstPickupDate: "2027-06-10", pickupFirstOffset: -3, pickupLastOffset: -3 });
        const choices = Object.fromEntries(thursday.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
        const signup = await saved({ productId: thursday.id, choices, pickupDate: JUNE_13 });
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("confirmed");
        return thursday;
      };

      it("AC6: with no pickup_weeks row it is the product's own day, June 10 alone, not moved", async () => {
        const thursday = await confirmedThursday();
        expect(await repo.findSignupConfirmation(memberId, thursday.id)).toMatchObject({ pickupDate: JUNE_13, firstDay: "2027-06-10", lastDay: "2027-06-10", moved: false });
      });

      it("AC6: with a pickup_weeks row moving the week to Friday, June 11, it is that day, moved", async () => {
        const thursday = await confirmedThursday();
        await repo.savePickupWeek(thursday.id, { weekOf: JUNE_13, closedAt: null, note: null, firstDay: "2027-06-11", lastDay: "2027-06-11" });
        expect(await repo.findSignupConfirmation(memberId, thursday.id)).toMatchObject({ pickupDate: JUNE_13, firstDay: "2027-06-11", lastDay: "2027-06-11", moved: true });
      });
    });

    describe("AC11 — a row freezes when its charge is out", () => {
      /** A save, however an adapter refuses it: these hold what is stored afterwards. */
      const refused = (over: Partial<PendingSignupInput> = {}) => repo.savePendingSignup(input(over)).catch(() => null);

      it("AC11: a save after the signup is confirmed makes no second row: nothing is pending and the one subscription stays active", async () => {
        const signup = await saved();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        await refused({ choices: picks(1, 0), firstChargeCents: 8000, weeklyCents: 8000 });
        expect(await pending()).toBeNull();
        expect(await repo.findActiveSubscription(memberId, product.id)).toEqual({ id: signup.subscriptionId });
      });

      it("AC11: a save over a pending row whose charge is out rewrites nothing", async () => {
        const first = await saved();
        await repo.startSignupCharge(first.subscriptionId, SENT_AT);
        await refused({ choices: picks(1, 1), firstChargeCents: 8000, weeklyCents: 8000, pickupDate: "2027-01-10" });
        const found = await pending();
        expect(found).toMatchObject({
          subscriptionId: first.subscriptionId,
          ledgerId: first.ledgerId,
          attempt: 1,
          chargeSentAt: SENT_AT,
          amountCents: 5000,
          weeklyCents: 5000,
          pickupDate: "2027-01-03",
        });
        expect(sorted(found?.optionIds)).toEqual(sorted(Object.values(picks(0, 0))));
      });

      it("AC11: startSignupCharge returns the amount and the attempt of the row it bound", async () => {
        const signup = await saved({ firstChargeCents: 8000, weeklyCents: 8000 });
        expect(await repo.startSignupCharge(signup.subscriptionId, SENT_AT)).toMatchObject({ amountCents: 8000, attempt: 1 });
      });

      it("AC11: after a decline's rewrite it returns the rewritten amount and the new attempt", async () => {
        const first = await saved();
        await repo.startSignupCharge(first.subscriptionId, SENT_AT);
        await repo.recordSignupDecline(first.ledgerId);
        await saved({ firstChargeCents: 8000, weeklyCents: 8000 });
        expect(await repo.startSignupCharge(first.subscriptionId, LATER_AT)).toMatchObject({ amountCents: 8000, attempt: 2 });
      });

      it("AC11: a second start does not bind: the first moment stays, and the loser gets no amount to charge", async () => {
        const signup = await saved();
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        const lost = await repo.startSignupCharge(signup.subscriptionId, LATER_AT);
        expect((await pending())?.chargeSentAt).toEqual(SENT_AT);
        expect(lost ?? null).toBeNull();
      });

      it('AC11: confirmSignupRows with an amount that is not the ledger\'s returns "mismatch" and leaves the row pending', async () => {
        const signup = await saved({ firstChargeCents: 8000, weeklyCents: 8000 });
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", 7000, PAID_AT)).toBe("mismatch");
        expect(await pending()).toMatchObject({ subscriptionId: signup.subscriptionId, ledgerStatus: "pending", amountCents: 8000 });
        expect(await repo.findActiveSubscription(memberId, product.id)).toBeNull();
      });
    });

    // Issue 57: the cap, on a product of its own so that `BOX` stays at 50 for everything above.
    describe("issue 57 — the cap", () => {
      let others = 0;

      const capped = (cap: number) => addProduct({ ...BOX, name: "Capped", cap });

      const choicesOf = (on: ProductWithOptions) => Object.fromEntries(on.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));

      /** The member's pending rows on `on`, with no card: Ada's, or a new member's. */
      const rowsOn = async (on: ProductWithOptions, who?: string): Promise<PendingSignup> =>
        saved({ memberId: who ?? (await repo.createMember({ email: `other-${++others}@example.com` })).id, productId: on.id, choices: choicesOf(on) });

      /** A new member with a pending row whose charge is out, unanswered. */
      const boundOn = async (on: ProductWithOptions): Promise<PendingSignup> => {
        const signup = await rowsOn(on);
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        return signup;
      };

      /** A new member with an active subscription. */
      const activeOn = async (on: ProductWithOptions): Promise<PendingSignup> => {
        const signup = await rowsOn(on);
        await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, PAID_AT);
        return signup;
      };

      const adaOn = (on: ProductWithOptions) => repo.findPendingSignup(memberId, on.id);

      describe("AC1 — countHeldSpots", () => {
        it("AC1 (issue 57): an active subscription holds a spot", async () => {
          await activeOn(product);
          expect(await repo.countHeldSpots(product.id)).toBe(1);
        });

        it("AC1 (issue 57): a pending row whose charge is out holds a spot", async () => {
          await boundOn(product);
          expect(await repo.countHeldSpots(product.id)).toBe(1);
        });

        it("AC1 (issue 57): a pending row with no charge out holds none, which guards the two above", async () => {
          await rowsOn(product);
          expect(await repo.countHeldSpots(product.id)).toBe(0);
        });

        it("AC1 (issue 57): a row whose ledger row is declined holds none, its charge once out or not, which guards the two above", async () => {
          const carded = await boundOn(product);
          await repo.recordSignupDecline(carded.ledgerId);
          const cardless = await rowsOn(product);
          await repo.recordSignupDecline(cardless.ledgerId);
          expect(await repo.countHeldSpots(product.id)).toBe(0);
        });

        it("AC1 (issue 57): with one of each only the active row and the bound row count", async () => {
          await activeOn(product);
          await boundOn(product);
          await rowsOn(product);
          const declined = await boundOn(product);
          await repo.recordSignupDecline(declined.ledgerId);
          expect(await repo.countHeldSpots(product.id)).toBe(2);
        });

        it("AC1 (issue 57): a spot held on another product does not count here", async () => {
          const crate = await capped(50);
          await activeOn(product);
          await activeOn(crate);
          await boundOn(crate);
          expect(await repo.countHeldSpots(product.id)).toBe(1);
          expect(await repo.countHeldSpots(crate.id)).toBe(2);
        });
      });

      describe("AC7 — the bind refuses at the cap", () => {
        it('AC7 (issue 57): with the cap held, startSignupCharge returns "sold_out" and the row stays pending with no charge out', async () => {
          const club = await capped(1);
          await boundOn(club);
          const mine = await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toBe("sold_out");
          expect(await adaOn(club)).toMatchObject({ subscriptionId: mine.subscriptionId, ledgerStatus: "pending", attempt: 1, chargeSentAt: null });
          expect(await repo.countHeldSpots(club.id)).toBe(1);
        });

        it('AC7 (issue 57): an active subscription fills the cap as a held row does: "sold_out"', async () => {
          const club = await capped(1);
          await activeOn(club);
          const mine = await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toBe("sold_out");
        });

        it('AC7 (issue 57): the last spot binds with its amount and attempt, and the next is "sold_out"', async () => {
          const club = await capped(2);
          await boundOn(club);
          const mine = await rowsOn(club, memberId);
          const last = await rowsOn(club);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toMatchObject({ amountCents: 5000, attempt: 1 });
          expect(await repo.startSignupCharge(last.subscriptionId, LATER_AT)).toBe("sold_out");
        });

        it("AC7 (issue 57): a rival's cardless pending row fills nothing, so the bind goes through, which guards the refusals above", async () => {
          const club = await capped(1);
          await rowsOn(club);
          const mine = await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toMatchObject({ amountCents: 5000, attempt: 1 });
        });
      });

      // What the row is outranks the cap: a member's own card must never read as the Supper Club selling out.
      describe("AC7 — the row's own state outranks the cap", () => {
        it('AC7 (issue 57): a row whose charge is out returns null at the cap, not "sold_out", and keeps its moment', async () => {
          const club = await capped(1);
          const mine = await rowsOn(club, memberId);
          await repo.startSignupCharge(mine.subscriptionId, SENT_AT);
          expect((await repo.startSignupCharge(mine.subscriptionId, LATER_AT)) ?? null).toBeNull();
          expect((await adaOn(club))?.chargeSentAt).toEqual(SENT_AT);
        });

        it('AC7 (issue 57): a row no longer pending returns null at the cap, not "sold_out"', async () => {
          const club = await capped(1);
          const mine = await rowsOn(club, memberId);
          await repo.confirmSignupRows(mine.ledgerId, "PAYMENT_1", mine.amountCents, PAID_AT);
          expect((await repo.startSignupCharge(mine.subscriptionId, LATER_AT)) ?? null).toBeNull();
        });

        it("AC7 (issue 57): a bind refuses a row whose ledger row is declined: null, and no charge is out", async () => {
          const mine = await saved();
          await repo.recordSignupDecline(mine.ledgerId);
          expect((await repo.startSignupCharge(mine.subscriptionId, SENT_AT)) ?? null).toBeNull();
          expect(await pending()).toMatchObject({ ledgerStatus: "declined", chargeSentAt: null });
        });

        it('AC7 (issue 57): at the cap that row still returns null, not "sold_out"', async () => {
          const club = await capped(1);
          await boundOn(club);
          const mine = await rowsOn(club, memberId);
          await repo.recordSignupDecline(mine.ledgerId);
          expect((await repo.startSignupCharge(mine.subscriptionId, SENT_AT)) ?? null).toBeNull();
          expect(await adaOn(club)).toMatchObject({ ledgerStatus: "declined", chargeSentAt: null });
        });
      });

      describe("AC11, AC12 — a decline releases the spot", () => {
        it("AC11 (issue 57): the decline alone takes the count down, and another member can then bind", async () => {
          const club = await capped(1);
          const holder = await boundOn(club);
          const mine = await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toBe("sold_out");
          expect(await repo.countHeldSpots(club.id)).toBe(1);

          await repo.recordSignupDecline(holder.ledgerId);

          expect(await repo.countHeldSpots(club.id)).toBe(0);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toMatchObject({ amountCents: 5000, attempt: 1 });
          expect(await repo.countHeldSpots(club.id)).toBe(1);
        });

        it('AC12 (issue 57): a declined row rewritten for its next attempt meets the cap at the bind: "sold_out", on attempt 2, with no charge out', async () => {
          const club = await capped(1);
          const mine = await rowsOn(club, memberId);
          await repo.startSignupCharge(mine.subscriptionId, SENT_AT);
          await repo.recordSignupDecline(mine.ledgerId);
          await boundOn(club);
          await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, LATER_AT)).toBe("sold_out");
          expect(await adaOn(club)).toMatchObject({ ledgerStatus: "pending", attempt: 2, chargeSentAt: null });
        });
      });

      describe("AC14 — a confirm has no cap check", () => {
        it("AC14 (issue 57): rows confirmed past the cap all confirm, and all hold a spot", async () => {
          const club = await capped(1);
          const first = await rowsOn(club);
          const second = await rowsOn(club);
          expect(await repo.confirmSignupRows(first.ledgerId, "PAYMENT_1", first.amountCents, PAID_AT)).toBe("confirmed");
          expect(await repo.confirmSignupRows(second.ledgerId, "PAYMENT_2", second.amountCents, PAID_AT)).toBe("confirmed");
          expect(await repo.countHeldSpots(club.id)).toBe(2);
        });
      });

      // Issue 139: the cap counts only active and held signups (countHeldSpots, unchanged), so a cancel frees a spot.
      describe("AC6 (issue 139) — a cancel releases the spot", () => {
        it("AC6 (issue 139): a product full before a cancel is below its cap after it, and another member's card then binds", async () => {
          const club = await capped(1);
          const holder = await activeOn(club);
          const mine = await rowsOn(club, memberId);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toBe("sold_out");

          expect(await repo.cancelSubscription(holder.subscriptionId, new Date("2026-11-20T15:00:00.000Z"))).toBe(true);

          expect(await repo.countHeldSpots(club.id)).toBe(0);
          expect(await repo.startSignupCharge(mine.subscriptionId, SENT_AT)).toMatchObject({ amountCents: 5000, attempt: 1 });
        });
      });

      // Issue 194: whether a comp holds a spot is the repository's construction, not each call's. Each case builds its
      // own repository, then a product on it, an active comped subscription and an active one not comped.
      describe("AC6 (issue 194) — a comped subscription and the cap", () => {
        /** The product's held spots on a repository built with `compsCountTowardCap`, holding one comp and one subscription not comped. */
        const heldWithAComp = async (compsCountTowardCap: boolean): Promise<number> => {
          const built = await makeWithOptions({ compsCountTowardCap });
          const club = await addProduct({ ...BOX, name: "Comped club" });
          const active = async (email: string): Promise<PendingSignup> => {
            const who = (await built.createMember({ email })).id;
            const signup = await built.savePendingSignup(input({ memberId: who, productId: club.id, choices: choicesOf(club) }));
            expect(await built.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, PAID_AT)).toBe("confirmed");
            return signup;
          };
          const comp = await active("comped@example.com");
          await active("paying@example.com");
          await markComped(comp.subscriptionId);
          return built.countHeldSpots(club.id);
        };

        it("AC6 (issue 194): built with comps not counting, a comped active subscription holds no spot; the active one not comped holds its own", async () => {
          expect(await heldWithAComp(false)).toBe(1);
        });

        it("AC6 (issue 194): built with comps counting, a comped active subscription holds a spot like any other", async () => {
          expect(await heldWithAComp(true)).toBe(2);
        });
      });
    });

    // Issue 59: the admin's list. Several paid rows on a subscription, and a member's two rows, are Postgres
    // only (src/adapters/postgres-repository.test.ts): the in-memory adapter cannot hold either.
    describe("issue 59 — listSubscribers", () => {
      const ADA: AccountDetails = { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" };

      /** A member's rows on `on`, paid at `paidAt`. */
      const activeOn = async (on: ProductWithOptions, who: string, paidAt = PAID_AT): Promise<PendingSignup> => {
        const choices = Object.fromEntries(on.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
        const signup = await saved({ memberId: who, productId: on.id, choices });
        await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, paidAt);
        return signup;
      };

      const newMember = async (email: string): Promise<string> => (await repo.createMember({ email })).id;

      it("AC3: an active subscription comes back with its member, its options and the date it was paid", async () => {
        await repo.saveAccount(ADA);
        const signup = await saved({ choices: picks(1, 1) });
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);

        expect(await repo.listSubscribers(product.id)).toEqual([
          {
            subscriptionId: signup.subscriptionId,
            memberId,
            firstName: "Ada",
            lastName: "Lovelace",
            email: "ada@example.com",
            phone: "216-555-0100",
            options: [
              { typeName: "How many people?", optionName: "3–4 people" },
              { typeName: "Which menu?", optionName: "Vegan" },
            ],
            joinedDate: "2026-11-06",
            status: "active",
            refundOwed: false,
            cardDeclined: false,
            employee: false,
            role: "member",
            comped: false,
          },
        ]);
      });

      // Issue 375, AC3: whether each subscription is comped, as stored (db:comp sets it).
      it("AC3 (issue 375): each row says whether its subscription is comped: true for a comped one, false for one not comped", async () => {
        const comp = await activeOn(product, memberId);
        await markComped(comp.subscriptionId);
        const paying = await activeOn(product, await newMember("grace@example.com"));

        const rows = await repo.listSubscribers(product.id);

        expect(Object.fromEntries(rows.map((row) => [row.subscriptionId, row.comped]))).toEqual({
          [comp.subscriptionId]: true,
          [paying.subscriptionId]: false,
        });
      });

      it("AC3: a member with no details reads as nulls, and is listed however their email stands", async () => {
        await activeOn(product, memberId);
        expect(await repo.listSubscribers(product.id)).toEqual([
          expect.objectContaining({ firstName: null, lastName: null, phone: null, email: "ada@example.com" }),
        ]);
      });

      it("AC3: pending rows are left out: with no card, with a card and with a decline", async () => {
        const held = await activeOn(product, memberId);
        await saved({ memberId: await newMember("cardless@example.com") });
        const carded = await saved({ memberId: await newMember("carded@example.com") });
        await repo.startSignupCharge(carded.subscriptionId, SENT_AT);
        const declined = await saved({ memberId: await newMember("declined@example.com") });
        await repo.recordSignupDecline(declined.ledgerId);

        expect((await repo.listSubscribers(product.id)).map((row) => row.subscriptionId)).toEqual([held.subscriptionId]);
      });

      it("AC3: another product's subscriptions are left out", async () => {
        const crate = await addProduct({ ...BOX, name: "Crate" });
        const held = await activeOn(product, memberId);
        await activeOn(crate, await newMember("grace@example.com"));

        expect((await repo.listSubscribers(product.id)).map((row) => row.subscriptionId)).toEqual([held.subscriptionId]);
      });

      it("AC3: options are in option-type position order, not by name", async () => {
        const [sizes, menus] = BOX.optionTypes;
        if (!sizes || !menus) throw new Error("BOX has two option types");
        const reversed = await addProduct({ ...BOX, name: "Reversed", optionTypes: [{ ...menus, position: 1 }, { ...sizes, position: 2 }] });
        await activeOn(reversed, memberId);

        const [row] = await repo.listSubscribers(reversed.id);

        expect(row?.options.map((option) => option.typeName)).toEqual(["Which menu?", "How many people?"]);
      });

      it("AC3: two reads give the rows in the same order", async () => {
        await activeOn(product, memberId);
        await activeOn(product, await newMember("grace@example.com"));
        await activeOn(product, await newMember("linh@example.com"));

        const first = await repo.listSubscribers(product.id);

        expect(first).toHaveLength(3);
        expect(await repo.listSubscribers(product.id)).toEqual(first);
      });

      it.each([
        ["an evening in winter, already tomorrow in UTC", "2026-12-02T03:30:00.000Z", "2026-12-01"],
        ["just after midnight in winter", "2026-12-02T05:30:00.000Z", "2026-12-02"],
        ["an evening in summer, already tomorrow in UTC", "2026-07-02T03:30:00.000Z", "2026-07-01"],
      ])("AC11: a payment on %s is joined on Cleveland's date", async (_what, paidAt, joined) => {
        await activeOn(product, memberId, new Date(paidAt));
        expect((await repo.listSubscribers(product.id))[0]?.joinedDate).toBe(joined);
      });
    });

    // Issue 138: picks are dated sets. A signup writes its one set at its ledger row's week; the account pages and the
    // admin's list read the newest set, whatever week it starts from. Which set a given week reads is the week credit
    // contract's (src/adapters/week-credit-contract.ts), where switchPicks' own rules are too.
    describe("issue 138 — the signup's set, and the newest set", () => {
      const THREE_FOUR_VEGAN = [
        { typeName: "How many people?", optionName: "3–4 people" },
        { typeName: "Which menu?", optionName: "Vegan" },
      ];

      /** Ada's signup for January 3 at the first size and menu, charged. */
      const confirmed = async (): Promise<PendingSignup> => {
        const signup = await saved();
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("confirmed");
        return signup;
      };

      it("AC4: a signup saved again for an earlier week writes its picks at that week: its paid week reads them, and they start from it", async () => {
        await saved({ pickupDate: "2027-01-10" });
        const signup = await saved({ pickupDate: "2027-01-03", choices: picks(1, 0) });
        expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT)).toBe("confirmed");
        expect((await repo.listMemberWeeks(signup.subscriptionId)).paid).toEqual([
          {
            weekOf: "2027-01-03",
            amountCents: 5000,
            weekCredit: false,
            options: [
              { typeName: "How many people?", optionName: "3–4 people" },
              { typeName: "Which menu?", optionName: "Standard" },
            ],
          },
        ]);
        expect((await repo.findSignupConfirmation(memberId, product.id))?.optionsFromWeek).toBe("2027-01-03");
      });

      it("AC5: after a switch, findSignupConfirmation gives the newest set, its from_week, its choices and the new weekly price, though the set starts at a week to come", async () => {
        const signup = await confirmed();
        expect(await repo.switchPicks(signup.subscriptionId, picks(1, 1), "2027-01-24", 8000)).toBe("switched");
        expect(await repo.findSignupConfirmation(memberId, product.id)).toMatchObject({
          pickupDate: "2027-01-03",
          weeklyCents: 8000,
          options: THREE_FOUR_VEGAN,
          optionsFromWeek: "2027-01-24",
          choices: picks(1, 1),
        });
      });

      it("AC5: after a switch, listSubscribers gives the subscription's newest set", async () => {
        const signup = await confirmed();
        await repo.switchPicks(signup.subscriptionId, picks(1, 1), "2027-01-24", 8000);
        expect((await repo.listSubscribers(product.id)).map((row) => row.options)).toEqual([THREE_FOUR_VEGAN]);
      });
    });

    // Issue 139: a cancel is a status on the subscription and the time it happened; the ledger is not touched. A second
    // cancel writing nothing, active-and-cancelled in listSubscribers and refundOwed are owned here; the actions test
    // only where they send the member or admin. refundOwed after a week credit is spent is the week credit contract's
    // (src/adapters/week-credit-contract.ts), which has the seam that spends one.
    describe("issue 139 — cancelSubscription, findMemberSubscription and a cancelled subscription", () => {
      const CANCELLED_AT = new Date("2026-11-20T15:00:00.000Z");
      const LATER = new Date("2026-11-27T15:00:00.000Z");
      // BOX's January 3, granted a week credit when closed after it was paid.
      const CLOSED_AT = new Date("2027-01-03T16:00:00.000Z");

      /** A member's signup for January 3, charged: Ada's, or the member given. */
      const confirmed = async (who: string = memberId, on: ProductWithOptions = product): Promise<PendingSignup> => {
        const choices = Object.fromEntries(on.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
        const signup = await saved({ memberId: who, productId: on.id, choices });
        expect(await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, PAID_AT)).toBe("confirmed");
        return signup;
      };

      const newMember = async (email: string): Promise<string> => (await repo.createMember({ email })).id;

      /** The subscription's row in listSubscribers, by id. */
      const listed = async (subscriptionId: string) => (await repo.listSubscribers(product.id)).find((row) => row.subscriptionId === subscriptionId);

      /** A tick of the real clock, so a later row's created_at is later in either adapter. */
      const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

      describe("AC1 — findMemberSubscription and cancelSubscription", () => {
        it("AC1: an active subscription comes back as findSignupConfirmation gives it, with status active and cancelledAt null", async () => {
          await confirmed();
          const confirmation = await repo.findSignupConfirmation(memberId, product.id);
          expect(confirmation).not.toBeNull();
          expect(await repo.findMemberSubscription(memberId, product.id)).toEqual({ ...confirmation, status: "active", cancelledAt: null, declinedWeek: null, needsCard: true });
        });

        it("AC1: cancelSubscription on an active subscription is true; it then reads as cancelled, at the time given, its signup details unchanged", async () => {
          const signup = await confirmed();
          const confirmation = await repo.findSignupConfirmation(memberId, product.id);
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await repo.findMemberSubscription(memberId, product.id)).toEqual({ ...confirmation, status: "cancelled", cancelledAt: CANCELLED_AT, declinedWeek: null, needsCard: false });
        });

        it("AC1: a cancel leaves the ledger as it was: the subscription's paid rows and week credits read the same after it", async () => {
          const signup = await confirmed();
          await repo.closePickupWeek(product.id, "2027-01-03", null, CLOSED_AT);
          const before = await repo.listMemberWeeks(signup.subscriptionId);
          expect(before.weekCredits).toHaveLength(1);
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await repo.listMemberWeeks(signup.subscriptionId)).toEqual(before);
        });

        it("AC1: a cancel is that subscription's alone: another member's stays active", async () => {
          const ada = await confirmed();
          const grace = await newMember("grace@example.com");
          await confirmed(grace);
          expect(await repo.cancelSubscription(ada.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await repo.findMemberSubscription(grace, product.id)).toMatchObject({ status: "active", cancelledAt: null });
        });

        it("AC1: a cancel that its withActor rolls back writes nothing: the subscription stays active", async () => {
          const signup = await confirmed();
          const failure = new Error("fn failed after cancelling");
          await expect(
            repo.withActor({ member: memberId }, async (r) => {
              expect(await r.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
              throw failure;
            }),
          ).rejects.toBe(failure);
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ status: "active", cancelledAt: null });
        });

        it("AC1: findMemberSubscription gives the product asked for: a member subscribed to two products gets each one's", async () => {
          const crate = await addProduct({ ...BOX, name: "Crate" });
          const box = await confirmed();
          const crated = await confirmed(memberId, crate);
          expect((await repo.findMemberSubscription(memberId, product.id))?.subscriptionId).toBe(box.subscriptionId);
          expect((await repo.findMemberSubscription(memberId, crate.id))?.subscriptionId).toBe(crated.subscriptionId);
        });

        it("AC1: a pending signup, with or without a decline, and no subscription at all give null; guards the cases above", async () => {
          const declined = await saved();
          await repo.recordSignupDecline(declined.ledgerId);
          const grace = await newMember("grace@example.com");
          await saved({ memberId: grace });
          expect(await repo.findMemberSubscription(memberId, product.id)).toBeNull();
          expect(await repo.findMemberSubscription(grace, product.id)).toBeNull();
          expect(await repo.findMemberSubscription(await newMember("linh@example.com"), product.id)).toBeNull();
        });
      });

      describe("AC10 — a cancel of a subscription that is not active writes nothing", () => {
        it("AC10: a second cancel is false, and the subscription keeps the first cancel's time", async () => {
          const signup = await confirmed();
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await repo.cancelSubscription(signup.subscriptionId, LATER)).toBe(false);
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ status: "cancelled", cancelledAt: CANCELLED_AT });
        });

        it("AC10: a pending subscription is false, and stays pending", async () => {
          const signup = await saved();
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(false);
          expect(await pending()).toMatchObject({ subscriptionId: signup.subscriptionId, ledgerStatus: "pending" });
        });

        it("AC10: an unknown id and a string that isn't a UUID are false", async () => {
          await confirmed();
          for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) expect(await repo.cancelSubscription(id, CANCELLED_AT)).toBe(false);
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ status: "active" });
        });
      });

      describe("AC7 — signing up again", () => {
        it("AC7: once cancelled, the signup pages' checks do not see the member as subscribed: findActiveSubscription and findSignupConfirmation are null", async () => {
          const signup = await confirmed();
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await repo.findActiveSubscription(memberId, product.id)).toBeNull();
          expect(await repo.findSignupConfirmation(memberId, product.id)).toBeNull();
        });

        it("AC7: a member whose subscription is cancelled signs up again as a new subscription; paid, it is the one findMemberSubscription gives, active", async () => {
          const first = await confirmed();
          expect(await repo.cancelSubscription(first.subscriptionId, CANCELLED_AT)).toBe(true);
          await tick();
          const again = await confirmed();
          expect(again.subscriptionId).not.toBe(first.subscriptionId);
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ subscriptionId: again.subscriptionId, status: "active", cancelledAt: null });
        });

        it("AC7: while the new signup is still pending, findMemberSubscription gives the cancelled one, which has a paid row", async () => {
          const first = await confirmed();
          expect(await repo.cancelSubscription(first.subscriptionId, CANCELLED_AT)).toBe(true);
          await tick();
          await saved();
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ subscriptionId: first.subscriptionId, status: "cancelled" });
        });

        it("AC7: of two cancelled subscriptions, findMemberSubscription gives the newer", async () => {
          const first = await confirmed();
          expect(await repo.cancelSubscription(first.subscriptionId, CANCELLED_AT)).toBe(true);
          await tick();
          const again = await confirmed();
          expect(await repo.cancelSubscription(again.subscriptionId, LATER)).toBe(true);
          expect(await repo.findMemberSubscription(memberId, product.id)).toMatchObject({ subscriptionId: again.subscriptionId, status: "cancelled", cancelledAt: LATER });
        });
      });

      describe("AC9, AC4 — listSubscribers reads active and cancelled subscriptions", () => {
        it("AC9: a cancelled subscription is listed, with status cancelled, beside an active one with status active", async () => {
          const ada = await confirmed();
          const grace = await confirmed(await newMember("grace@example.com"));
          expect(await repo.cancelSubscription(ada.subscriptionId, CANCELLED_AT)).toBe(true);
          const rows = await repo.listSubscribers(product.id);
          expect(Object.fromEntries(rows.map((row) => [row.subscriptionId, row.status]))).toEqual({
            [ada.subscriptionId]: "cancelled",
            [grace.subscriptionId]: "active",
          });
        });

        it("AC4: a cancelled subscription holding an unspent week credit owes a refund", async () => {
          const signup = await confirmed();
          await repo.closePickupWeek(product.id, "2027-01-03", null, CLOSED_AT);
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await listed(signup.subscriptionId)).toMatchObject({ status: "cancelled", refundOwed: true });
        });

        it("AC4: a cancelled subscription with no week credit owes none", async () => {
          const signup = await confirmed();
          expect(await repo.cancelSubscription(signup.subscriptionId, CANCELLED_AT)).toBe(true);
          expect(await listed(signup.subscriptionId)).toMatchObject({ status: "cancelled", refundOwed: false });
        });

        it("AC4: an active subscription holding an unspent week credit owes none: it will use it", async () => {
          const signup = await confirmed();
          await repo.closePickupWeek(product.id, "2027-01-03", null, CLOSED_AT);
          expect(await listed(signup.subscriptionId)).toMatchObject({ status: "active", refundOwed: false });
        });
      });
    });

    // Issue 263: the admin's list is one row per person, grouped in plain code (src/member-list.ts) over listSubscribers'
    // rows, whose order breaks a same-day tie; and the members who have an account but no paid subscription.
    describe("issue 263 — listSubscribers' member and order, and listUnsubscribedMembers", () => {
      const CANCELLED_AT = new Date("2026-11-20T15:00:00.000Z");
      const ADA: AccountDetails = { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" };

      /** A tick of the real clock, so a later row's created_at is later in either adapter. */
      const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
      const newMember = async (email: string): Promise<string> => {
        await tick();
        return (await repo.createMember({ email })).id;
      };
      /** A member's signup on `on`, charged at `paidAt`. */
      const confirmed = async (who: string = memberId, on: ProductWithOptions = product, paidAt: Date = PAID_AT): Promise<PendingSignup> => {
        const choices = Object.fromEntries(on.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"]));
        const signup = await saved({ memberId: who, productId: on.id, choices });
        expect(await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, paidAt)).toBe("confirmed");
        return signup;
      };
      const unsubscribed = async (on: ProductWithOptions = product) => (await repo.listUnsubscribedMembers(on.id)).map((row) => row.email);

      describe("AC1, AC2 — listSubscribers", () => {
        it("AC1: each subscription carries its member's id: a member's cancelled one and the one they joined again with, and another member's", async () => {
          const first = await confirmed();
          expect(await repo.cancelSubscription(first.subscriptionId, CANCELLED_AT)).toBe(true);
          await tick();
          const again = await confirmed();
          const grace = await newMember("grace@example.com");
          const graces = await confirmed(grace);

          const rows = await repo.listSubscribers(product.id);

          expect(Object.fromEntries(rows.map((row) => [row.subscriptionId, row.memberId]))).toEqual({
            [first.subscriptionId]: memberId,
            [again.subscriptionId]: memberId,
            [graces.subscriptionId]: grace,
          });
        });

        it("AC2: the rows come in first-payment order: two subscriptions paid the opposite way round to their signups come back in the order they were paid", async () => {
          const ada = await saved();
          const grace = await newMember("grace@example.com");
          await tick();
          const graces = await saved({ memberId: grace });
          expect(await repo.confirmSignupRows(graces.ledgerId, "PAYMENT_GRACE", graces.amountCents, PAID_AT)).toBe("confirmed");
          expect(await repo.confirmSignupRows(ada.ledgerId, "PAYMENT_ADA", ada.amountCents, LATER_AT)).toBe("confirmed");

          expect((await repo.listSubscribers(product.id)).map((row) => row.subscriptionId)).toEqual([graces.subscriptionId, ada.subscriptionId]);
        });
      });

      describe("AC7 — listUnsubscribedMembers", () => {
        it("AC7: a member who never signed up is listed with their name, email, phone, the Cleveland day their account was made, and not confirmed", async () => {
          await repo.saveAccount(ADA);
          const member = await repo.findMemberById(memberId);
          if (!member) throw new Error("the member made before each test is gone");

          expect(await repo.listUnsubscribedMembers(product.id)).toEqual([
            {
              memberId,
              firstName: "Ada",
              lastName: "Lovelace",
              email: "ada@example.com",
              phone: "216-555-0100",
              createdDate: clevelandDate(member.createdAt),
              confirmed: false,
              employee: false,
              role: "member",
            },
          ]);
        });

        it("AC7: a member with no details reads as nulls", async () => {
          expect(await repo.listUnsubscribedMembers(product.id)).toEqual([expect.objectContaining({ memberId, firstName: null, lastName: null, phone: null })]);
        });

        it("AC7: once the member's email is confirmed, they are listed as confirmed", async () => {
          await repo.confirmMemberEmail(memberId, PAID_AT);
          expect(await repo.listUnsubscribedMembers(product.id)).toEqual([expect.objectContaining({ memberId, confirmed: true })]);
        });

        // Issue 375, AC1: the member-only filter is gone, so an admin with no paid subscription is listed, as stored, in the
        // same order as everyone else.
        it("AC1 (issue 375): an admin with no paid subscription is listed with role admin, the newest account first", async () => {
          await tick();
          await repo.createMember({ email: "lenny@example.com", role: "admin" });
          expect((await repo.listUnsubscribedMembers(product.id)).map((row) => ({ email: row.email, role: row.role }))).toEqual([
            { email: "lenny@example.com", role: "admin" },
            { email: "ada@example.com", role: "member" },
          ]);
        });

        it("AC7: a member with an active subscription, and one whose subscription is cancelled, are not listed", async () => {
          await confirmed(await newMember("grace@example.com"));
          const linh = await confirmed(await newMember("linh@example.com"));
          expect(await repo.cancelSubscription(linh.subscriptionId, CANCELLED_AT)).toBe(true);

          expect(await unsubscribed()).toEqual(["ada@example.com"]);
        });

        it("AC7: a member whose first payment is pending, out with Square, or declined is listed", async () => {
          await saved({ memberId: await newMember("cardless@example.com") });
          const carded = await saved({ memberId: await newMember("carded@example.com") });
          await repo.startSignupCharge(carded.subscriptionId, SENT_AT);
          const declined = await saved({ memberId: await newMember("declined@example.com") });
          await repo.recordSignupDecline(declined.ledgerId);

          expect((await unsubscribed()).sort()).toEqual(["ada@example.com", "carded@example.com", "cardless@example.com", "declined@example.com"]);
        });

        it("AC7: a member who cancelled and is partway through joining again is not listed", async () => {
          const first = await confirmed();
          expect(await repo.cancelSubscription(first.subscriptionId, CANCELLED_AT)).toBe(true);
          await tick();
          await saved();
          await newMember("grace@example.com");

          expect(await unsubscribed()).toEqual(["grace@example.com"]);
        });

        it("AC7: a member subscribed only to another product is listed for this one, and not for that one", async () => {
          const crate = await addProduct({ ...BOX, name: "Crate" });
          await confirmed(await newMember("grace@example.com"), crate);

          expect((await unsubscribed()).sort()).toEqual(["ada@example.com", "grace@example.com"]);
          expect(await unsubscribed(crate)).toEqual(["ada@example.com"]);
        });

        it("AC7: the newest account comes first", async () => {
          await newMember("grace@example.com");
          await newMember("linh@example.com");

          expect(await unsubscribed()).toEqual(["linh@example.com", "grace@example.com", "ada@example.com"]);
        });
      });
    });

    // Issue 315, AC11: both lists carry each row's employee mark and role as stored, and the screen asks isEmployee
    // (src/members.test.ts), so the rule has no copy in SQL. How a mark is set is the repository contract's.
    describe("issue 315 — the employee mark and role on both lists", () => {
      const confirmed = async (who: string): Promise<PendingSignup> => {
        const signup = await saved({ memberId: who });
        expect(await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, PAID_AT)).toBe("confirmed");
        return signup;
      };

      it("AC11: listSubscribers gives each row its member's mark and role: a marked member, an unmarked admin and an unmarked member", async () => {
        const marked = await confirmed(memberId);
        await repo.setEmployee(memberId, true);
        const lenny = await repo.createMember({ email: "lenny@example.com", role: "admin" });
        const admins = await confirmed(lenny.id);
        const plain = await confirmed((await repo.createMember({ email: "grace@example.com" })).id);

        const rows = await repo.listSubscribers(product.id);

        expect(Object.fromEntries(rows.map((row) => [row.subscriptionId, { employee: row.employee, role: row.role }]))).toEqual({
          [marked.subscriptionId]: { employee: true, role: "member" },
          [admins.subscriptionId]: { employee: false, role: "admin" },
          [plain.subscriptionId]: { employee: false, role: "member" },
        });
      });

      it("AC11: listUnsubscribedMembers gives each row its mark and role: a marked member and an unmarked one", async () => {
        await repo.setEmployee(memberId, true);
        const grace = await repo.createMember({ email: "grace@example.com" });

        const rows = await repo.listUnsubscribedMembers(product.id);

        expect(Object.fromEntries(rows.map((row) => [row.memberId, { employee: row.employee, role: row.role }]))).toEqual({
          [memberId]: { employee: true, role: "member" },
          [grace.id]: { employee: false, role: "member" },
        });
      });
    });
  });
}
