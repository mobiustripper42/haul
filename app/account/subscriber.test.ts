// Issue 155, AC1: the gate the account pages share, with `next/headers` faked and the composition root mocked, as
// app/account/page.test.ts renders /account. A signed-in request is an ocf_session cookie for a member in an
// InMemoryRepository; a subscription is the rows a paid signup leaves. Who counts as signed in is
// app/session.test.ts's; which subscription is found is findMemberSubscription's. Issue 260: nobody is sent away for having
// none, so the three states of a member who never joined are run here, and each page's and action's test checks one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Member } from "@core/members.js";
import type { PendingSignup } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_KEY } from "@core/settings.js";
import { signSession } from "@core/sign-in/session.js";
import { addSupperClub } from "../admin/subscribers-fixture";
import { loadShare } from "../csa/season";
import { emptyRequest } from "../next-headers-fake";
import { redirectOf } from "../screen-test-helpers";
import { buyShare, SEASON } from "./share-fixture";
import { holdsBoth, requireAccount } from "./subscriber";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the gate has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));

const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.useRealTimers();
});

const signIn = (member: Member): void => {
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
};

const ada = (): Promise<Member> => services.repo.createMember({ email: "ada@example.com" });

const signup = (member: Member): Promise<PendingSignup> =>
  services.repo.savePendingSignup({
    memberId: member.id,
    productId: product.id,
    choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
    firstChargeCents: 4500,
    weeklyCents: 4500,
    pickupDate: "2027-01-03",
    consentText: "I agree to a weekly charge of $45.",
    consentAt: new Date("2026-12-01T17:00:00.000Z"),
  });

describe("AC1 (issue 155) — requireAccount", () => {
  it("AC1: a signed-out visitor is sent to /sign-in", async () => {
    await expect(redirectOf(requireAccount())).resolves.toBe("/sign-in");
  });

  it.each([
    ["no subscription at all", async () => {}],
    ["a pending signup", async (member: Member) => void (await signup(member))],
    ["a declined first charge", async (member: Member) => services.repo.recordSignupDecline((await signup(member)).ledgerId)],
  ])("AC4, AC7, AC8, AC9 (issue 260): a signed-in member with %s is let in, with the member, the Supper Club and no subscription", async (_what, arrange) => {
    const member = await ada();
    await arrange(member);
    signIn(member);
    expect(await requireAccount()).toMatchObject({ member: { id: member.id }, product: { id: product.id }, confirmation: null });
  });

  it("AC1: a member with an active, paid subscription is let in, with the member, the Supper Club and the subscription", async () => {
    const member = await ada();
    const rows = await signup(member);
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    signIn(member);
    expect(await requireAccount()).toMatchObject({
      member: { id: member.id },
      product: { id: product.id },
      confirmation: { subscriptionId: rows.subscriptionId, pickupDate: "2027-01-03" },
    });
  });
});

// Issue 139: the gate lets in the member's newest subscription, active or cancelled, so a paid week still to come stays
// in reach after a cancel. Which subscription is newest is findMemberSubscription's (src/adapters/signup-contract.ts).
describe("issue 139 — requireAccount after a cancel", () => {
  /** The member's signup, paid. */
  const paid = async (member: Member): Promise<PendingSignup> => {
    const rows = await signup(member);
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    return rows;
  };

  it("AC5: a member whose subscription is cancelled is let in, with that subscription, cancelled", async () => {
    const member = await ada();
    const rows = await paid(member);
    await services.repo.cancelSubscription(rows.subscriptionId, NOW);
    signIn(member);
    expect(await requireAccount()).toMatchObject({
      member: { id: member.id },
      confirmation: { subscriptionId: rows.subscriptionId, status: "cancelled", cancelledAt: NOW },
    });
  });

  it("AC7: after a cancel and a new signup, paid, the gate gives the new subscription, active", async () => {
    const member = await ada();
    const first = await paid(member);
    expect(await services.repo.cancelSubscription(first.subscriptionId, NOW)).toBe(true);
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    const again = await paid(member);
    signIn(member);
    expect(await requireAccount()).toMatchObject({ confirmation: { subscriptionId: again.subscriptionId, status: "active", cancelledAt: null } });
  });
});

// Issue 290: "both" has one home, holdsBoth, and its edges are run here: a Supper Club subscription, active or cancelled,
// beside a paid share in the current season. Which subscription is found is requireAccount's (above) and which share is
// paid loadShare's (app/csa/season.test.ts); here each is read as they give it. Each page then has one accepted and one
// rejected case through it.
describe("AC1–AC4 (issue 290) — holdsBoth", () => {
  /** Ada's account as the pages read it, with a Supper Club subscription in `status` (or none) and a paid share (or none). */
  const arrange = async (status: "active" | "cancelled" | "none", withShare: boolean) => {
    const season = services.repo.addProduct(SEASON);
    const member = await ada();
    if (status !== "none") {
      const rows = await signup(member);
      await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
      if (status === "cancelled") expect(await services.repo.cancelSubscription(rows.subscriptionId, NOW)).toBe(true);
    }
    if (withShare) await buyShare(services.repo, member, season);
    signIn(member);
    const { confirmation } = await requireAccount();
    const share = await loadShare(member.id);
    expect(confirmation?.status ?? "none").toBe(status);
    expect(share !== null).toBe(withShare);
    return { confirmation, share };
  };

  it.each<[string, "active" | "cancelled"]>([
    ["an active", "active"],
    ["a cancelled", "cancelled"],
  ])("AC2: %s Supper Club subscription and a paid share hold both", async (_what, status) => {
    const { confirmation, share } = await arrange(status, true);
    expect(holdsBoth(confirmation, share)).toBe(true);
  });

  it.each<[string, "active" | "cancelled" | "none", boolean]>([
    ["a share and no Supper Club subscription", "none", true],
    ["an active Supper Club subscription and no share", "active", false],
    ["a cancelled Supper Club subscription and no share", "cancelled", false],
    ["neither", "none", false],
  ])("AC2: %s is not both", async (_what, status, withShare) => {
    const { confirmation, share } = await arrange(status, withShare);
    expect(holdsBoth(confirmation, share)).toBe(false);
  });
});

// Issue 316: the gate hands every account page the weekly amount the member will be charged: less the percent for an
// employee, following the mark as it stands. Who is an employee is memberDiscountPercent's (src/employee-discount.test.ts).
describe("AC11 (issue 316) — requireAccount's weekly amount", () => {
  /** Ada's signup at the first size, 8000 cents, paid: the weekly amount stored is the picks' full sum. */
  const subscribed = async (member: Member): Promise<void> => {
    const rows = await services.repo.savePendingSignup({
      memberId: member.id,
      productId: product.id,
      choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
      firstChargeCents: 7200,
      weeklyCents: 8000,
      pickupDate: "2027-01-03",
      consentText: "I agree to a weekly charge of $72.",
      consentAt: new Date("2026-12-01T17:00:00.000Z"),
    });
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
  };

  beforeEach(() => {
    services.repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, "10");
  });

  it("AC11: for a marked member the confirmation's weekly amount is the stored 8000 less 10 percent, 7200, and the percent is 10", async () => {
    const member = await ada();
    await subscribed(member);
    expect(await services.repo.setEmployee(member.id, true)).not.toBeNull();
    signIn(member);
    expect(await requireAccount()).toMatchObject({ discountPercent: 10, confirmation: { firstChargeCents: 7200, weeklyCents: 7200 } });
  });

  it("AC11: with the mark removed it is the stored 8000, and the percent is 0", async () => {
    const member = await ada();
    await subscribed(member);
    expect(await services.repo.setEmployee(member.id, true)).not.toBeNull();
    expect(await services.repo.setEmployee(member.id, false)).not.toBeNull();
    signIn(member);
    expect(await requireAccount()).toMatchObject({ discountPercent: 0, confirmation: { firstChargeCents: 7200, weeklyCents: 8000 } });
  });
});
