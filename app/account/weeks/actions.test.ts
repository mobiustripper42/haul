// Issue 137: Skip and Unskip on Upcoming weeks, through an InMemoryRepository with `next/headers` faked and `redirect`
// throwing as the real one does, as app/admin/weeks/actions.test.ts drives the admin's. Which week offers which button
// is upcomingRows' (src/account-weeks.test.ts), what the repository writes and refuses is its contract's
// (src/adapters/week-credit-contract.ts), and what the page says after is ./page.test.ts's. These hold what each action
// does with them: the gate, the cutoff read at the request, the match against the week's button, and where the
// member is sent back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { cutoffInstant } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_KEY } from "@core/settings.js";
import { signSession } from "@core/sign-in/session.js";
import { addSupperClub } from "../../admin/subscribers-fixture";
import { emptyRequest } from "../../next-headers-fake";
import { redirectOf } from "../../screen-test-helpers";
import { skipWeek, switchMeal, unskipWeek } from "./actions";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("Skip and Unskip send no email");
  },
  getSessionSecret: () => services.secret,
}));

// Wednesday, February 3, 2027, noon in Cleveland. Upcoming weeks lists February 7 to April 25. February 7's cutoff,
// the end of Monday, February 1, has passed; February 14's is the end of Monday, February 8.
const NOW = new Date("2027-02-03T17:00:00.000Z");
const PAST_CUTOFF = "2027-02-07";
const OPEN = "2027-02-14";
const WEEKS_PATH = "/account/weeks";
/** Issue 219: where a switch lands, on the account page that holds the meal card. */
const ACCOUNT_PATH = "/account";
const DAY = 24 * 60 * 60_000;

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

type Subscriber = { memberId: string; subscriptionId: string };

/** A member with an active subscription whose first week is `firstWeek`, paid at signup. Not signed in. */
const subscriber = async (email: string, firstWeek = "2027-01-03"): Promise<Subscriber> => {
  const member = await services.repo.createMember({ email });
  const signup = await services.repo.savePendingSignup({
    memberId: member.id,
    productId: product.id,
    choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
    firstChargeCents: 4500,
    weeklyCents: 4500,
    pickupDate: firstWeek,
    consentText: "I agree to a weekly charge of $45.",
    consentAt: new Date("2026-12-01T17:00:00.000Z"),
  });
  await services.repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, new Date("2026-12-01T17:00:05.000Z"));
  return { memberId: member.id, subscriptionId: signup.subscriptionId };
};

const signIn = (memberId: string): void => {
  request.current.cookies.ocf_session = signSession({ subjectId: memberId, expiresAt: new Date(NOW.getTime() + DAY).toISOString() }, services.secret);
};

/** Ada, subscribed and signed in. */
const ada = async (firstWeek?: string): Promise<Subscriber> => {
  const found = await subscriber("ada@example.com", firstWeek);
  signIn(found.memberId);
  return found;
};

const skippedOf = async (subscriptionId: string) => (await services.repo.listMemberWeeks(subscriptionId)).skipped;

/** A redirect's path and query, so a test does not depend on the order the parameters are written in. */
const landing = (url: string) => {
  const parsed = new URL(url, "http://haul.test");
  return { path: parsed.pathname, query: Object.fromEntries(parsed.searchParams) };
};

const CUTOFF_NOTICE = { path: WEEKS_PATH, query: { error: "cutoff" } };
/** Issue 219: a switch past its cutoff goes back to the account page with its own parameter. */
const SWITCH_CUTOFF_NOTICE = { path: ACCOUNT_PATH, query: { switchError: "cutoff" } };

describe("AC1 (issue 137) — skipWeek", () => {
  it("AC1: a Coming week before its cutoff is skipped: its skipped row is stored, and the member goes back to Upcoming weeks", async () => {
    const { subscriptionId } = await ada();
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([OPEN]);
  });

  it.each([
    ["skipWeek", skipWeek, async () => {}],
    [
      "unskipWeek",
      unskipWeek,
      async (subscriptionId: string) => {
        await services.repo.skipWeek(subscriptionId, OPEN);
      },
    ],
  ] as const)("AC1: %s writes as the signed-in member, so the audit trigger names them", async (_name, action, before) => {
    const { memberId, subscriptionId } = await ada();
    await before(subscriptionId);
    const withActor = vi.spyOn(services.repo, "withActor");
    await expect(redirectOf(action(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(withActor).toHaveBeenCalledWith({ member: memberId }, expect.any(Function));
  });
});

describe("AC2 (issue 137) — unskipWeek", () => {
  it("AC2: a Skipped week before its cutoff is unskipped: its skipped row is deleted, and the member goes back to Upcoming weeks", async () => {
    const { subscriptionId } = await ada();
    await services.repo.skipWeek(subscriptionId, OPEN);
    await expect(redirectOf(unskipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });
});

describe("AC3 (issue 137) — the cutoff, read at the request", () => {
  it("AC3: a skip for a Coming week whose cutoff has passed goes back with the cutoff Notice, and stores nothing", async () => {
    const { subscriptionId } = await ada();
    await expect(redirectOf(skipWeek(form({ week: PAST_CUTOFF }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC3: an unskip for a Skipped week whose cutoff has passed goes back with the cutoff Notice, and the skip stays", async () => {
    const { subscriptionId } = await ada();
    await services.repo.skipWeek(subscriptionId, PAST_CUTOFF);
    await expect(redirectOf(unskipWeek(form({ week: PAST_CUTOFF }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
    expect(await skippedOf(subscriptionId)).toEqual([PAST_CUTOFF]);
  });

  it.each([
    ["Paid", PAST_CUTOFF, (subscriptionId: string) => services.repo.addLedgerRow(subscriptionId, PAST_CUTOFF, "paid", 4500)],
    ["no longer listed", "2027-01-24", async () => {}],
  ] as const)("AC3: a skip for any week past its cutoff gets the Notice, whatever the week: %s", async (_what, week, before) => {
    const { subscriptionId } = await ada();
    await before(subscriptionId);
    await expect(redirectOf(skipWeek(form({ week }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC3: the cutoff is the clock's at the request: a week open when the page was drawn is refused once its cutoff has come", async () => {
    const { memberId, subscriptionId } = await ada();
    vi.setSystemTime(cutoffInstant(product, OPEN));
    request.current.cookies.ocf_session = signSession({ subjectId: memberId, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
    await expect(redirectOf(skipWeek(form({ week: OPEN }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });
});

describe("AC4 (issue 137) — the refusals go back silently", () => {
  it("AC4: a skip for a Paid week before its cutoff goes back with no Notice and stores nothing", async () => {
    const { subscriptionId } = await ada();
    await services.repo.addLedgerRow(subscriptionId, OPEN, "paid", 4500);
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC4: an unskip for a week with no skipped row goes back with no Notice", async () => {
    const { subscriptionId } = await ada();
    await expect(redirectOf(unskipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it.each([
    ["after the 12 listed", "2027-06-06"],
    ["not a Sunday", "2027-02-15"],
  ])("AC4: a skip for a week before its cutoff that is not listed (%s) goes back with no Notice and stores nothing", async (_what, week) => {
    const { subscriptionId } = await ada();
    await expect(redirectOf(skipWeek(form({ week })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC4: a week before the member's first week is not one of theirs: back with no Notice, nothing stored", async () => {
    const { subscriptionId } = await ada("2027-03-07");
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it.each([
    ["no real date", { week: "2027-02-31" }],
    ["words", { week: "next week" }],
    ["empty", { week: "" }],
    ["missing", {}],
  ])("AC4: a form whose week is %s goes back with no Notice and stores nothing", async (_what, fields: Record<string, string>) => {
    const { subscriptionId } = await ada();
    await expect(redirectOf(skipWeek(form(fields)))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC4: signed out, a skip is sent to sign in and stores nothing", async () => {
    const { subscriptionId } = await subscriber("ada@example.com");
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe("/sign-in");
    expect(await skippedOf(subscriptionId)).toEqual([]);
  });

  it("AC4: the subscription skipped is the signed-in member's own: a form naming another's is not read", async () => {
    const grace = await subscriber("grace@example.com");
    const { subscriptionId } = await ada();
    await expect(redirectOf(skipWeek(form({ week: OPEN, subscriptionId: grace.subscriptionId })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([OPEN]);
    expect(await skippedOf(grace.subscriptionId)).toEqual([]);
  });
});

describe("AC5 (issue 137) — a Week credit week", () => {
  it("AC5: a Week credit week before its cutoff can be skipped: its skipped row is stored", async () => {
    // February 7 paid, then closed: its week credit lands on February 14.
    const { subscriptionId } = await ada();
    await services.repo.addLedgerRow(subscriptionId, PAST_CUTOFF, "paid", 4500);
    await services.repo.closePickupWeek(product.id, PAST_CUTOFF, null, new Date("2027-02-02T15:00:00.000Z"));
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([OPEN]);
  });
});

// Issue 138: switchMeal. Which week is the switch week is switchWeek's and which forms are read strictChoices'
// (src/switch-meal.test.ts); what switchPicks stores, and when it is "unchanged", its contract's
// (src/adapters/week-credit-contract.ts). These hold each of the action's own branches once: the write as the member,
// the cutoff read at the request, the match against the switch week, a refused form, the gate, and an unchanged save.
// Ada's picks are each type's first option, 3–4 people and Standard, at a stored $45 a week: the picks' price today
// is $80, so a save that wrote the price would show it. Her switch week is February 14, the first listed week whose
// cutoff has not passed.
describe("issue 138 — switchMeal", () => {
  /** Each option type's id → the id of its option named in `names`. */
  const choiceOf = (names: string[]): Record<string, string> =>
    Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options.find((option) => names.includes(option.name))?.id ?? "no such option"]));

  /** The switch form: the week posted, and an option per type. */
  const switchForm = (week: string, choices: Record<string, string>): FormData => form({ week, ...choices });

  /** The member's newest set, the week it starts from, and the weekly price. */
  const mealOf = async (memberId: string) => {
    const found = await services.repo.findSignupConfirmation(memberId, product.id);
    return found && { options: found.options, optionsFromWeek: found.optionsFromWeek, weeklyCents: found.weeklyCents };
  };

  it("AC1: a save on the switch week stores the picks from that week on, priced as signup prices them, as the member, and goes back to the account page", async () => {
    const { memberId } = await ada();
    const withActor = vi.spyOn(services.repo, "withActor");
    await expect(redirectOf(switchMeal(switchForm(OPEN, choiceOf(["2 people", "Vegan"]))))).resolves.toBe(ACCOUNT_PATH);
    expect(await mealOf(memberId)).toEqual({
      options: [
        { typeName: "How many people", optionName: "2 people" },
        { typeName: "Which menu", optionName: "Vegan" },
      ],
      optionsFromWeek: OPEN,
      weeklyCents: 5000,
    });
    expect(withActor).toHaveBeenCalledWith({ member: memberId }, expect.any(Function));
  });

  it("AC3: a save posting a week whose cutoff has passed goes back with the cutoff Notice, and stores nothing", async () => {
    const { memberId } = await ada();
    const before = await mealOf(memberId);
    await expect(redirectOf(switchMeal(switchForm(PAST_CUTOFF, choiceOf(["2 people", "Vegan"])))).then(landing)).resolves.toEqual(SWITCH_CUTOFF_NOTICE);
    expect(await mealOf(memberId)).toEqual(before);
  });

  it("AC3: a save posting a listed week before its cutoff that is not the switch week goes back with no Notice, and stores nothing", async () => {
    const { memberId } = await ada();
    const before = await mealOf(memberId);
    await expect(redirectOf(switchMeal(switchForm("2027-02-21", choiceOf(["2 people", "Vegan"]))))).resolves.toBe(ACCOUNT_PATH);
    expect(await mealOf(memberId)).toEqual(before);
  });

  it("AC6: a form strictChoices refuses, a type with no option, goes back with no Notice, and stores nothing", async () => {
    const { memberId } = await ada();
    const before = await mealOf(memberId);
    const [size] = product.optionTypes;
    const only = { [size?.id ?? "no size type"]: size?.options[1]?.id ?? "no such option" };
    await expect(redirectOf(switchMeal(switchForm(OPEN, only)))).resolves.toBe(ACCOUNT_PATH);
    expect(await mealOf(memberId)).toEqual(before);
  });

  it("AC9 (issue 260): a member who never joined, switching on a week that is open, goes back to the account page, and nothing is written", async () => {
    const member = await services.repo.createMember({ email: "ada@example.com" });
    signIn(member.id);
    const withActor = vi.spyOn(services.repo, "withActor");
    await expect(redirectOf(switchMeal(switchForm(OPEN, choiceOf(["2 people", "Vegan"]))))).resolves.toBe(ACCOUNT_PATH);
    expect(withActor).not.toHaveBeenCalled();
  });

  it('AC7: an "unchanged" save of the picks held leaves weekly_cents as stored, though their price today differs, and goes back with no Notice', async () => {
    const { memberId } = await ada();
    const before = await mealOf(memberId);
    expect(before?.weeklyCents).toBe(4500);
    await expect(redirectOf(switchMeal(switchForm(OPEN, choiceOf(["3–4 people", "Standard"]))))).resolves.toBe(ACCOUNT_PATH);
    expect(await mealOf(memberId)).toEqual(before);
  });
});

// Issue 316, AC8: a switch stores the full price as the weekly amount, an employee's too: enrolment takes the discount off
// the picks for each week (src/adapters/charge-run-contract.ts). It catches a switch priced from a discounted product.
describe("AC8 (issue 316) — an employee's switch", () => {
  it("AC8: a marked member's switch to 2 people and Vegan stores their full 5000 as weekly_cents", async () => {
    services.repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, "10");
    const { memberId } = await ada();
    expect(await services.repo.setEmployee(memberId, true)).not.toBeNull();
    const choices = Object.fromEntries(
      product.optionTypes.map((type) => [type.id, type.options.find((option) => ["2 people", "Vegan"].includes(option.name))?.id ?? "no such option"]),
    );
    await expect(redirectOf(switchMeal(form({ week: OPEN, ...choices })))).resolves.toBe(ACCOUNT_PATH);
    expect(await services.repo.findSignupConfirmation(memberId, product.id)).toMatchObject({ optionsFromWeek: OPEN, weeklyCents: 5000 });
  });
});

// Issue 198: a locked subscription, one holding a declined row (February 7's, as the run at its cutoff left it). That no
// week offers a button and there is no switch week while locked is upcomingRows' and switchWeek's
// (src/account-weeks.test.ts, src/switch-meal.test.ts); here each action takes one locked case through them, its unlocked
// case being the issue 137 and 138 tests above. Every refusal goes back silently, as a stale form's does.
describe("issue 198 — the actions while locked", () => {
  const MAR_7 = "2027-03-07";

  /** Ada, subscribed and signed in, with March 7 skipped, then February 7 declined. */
  const lockedAda = async (): Promise<Subscriber> => {
    const found = await ada();
    await services.repo.skipWeek(found.subscriptionId, MAR_7);
    await services.repo.addLedgerRow(found.subscriptionId, PAST_CUTOFF, "declined", 4500);
    return found;
  };

  it("AC3: a skip for a week whose cutoff is still ahead goes back with no Notice, and stores nothing", async () => {
    const { subscriptionId } = await lockedAda();
    await expect(redirectOf(skipWeek(form({ week: OPEN })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([MAR_7]);
  });

  it("AC3: an unskip for a Skipped week whose cutoff is still ahead goes back with no Notice, and the skip stays", async () => {
    const { subscriptionId } = await lockedAda();
    await expect(redirectOf(unskipWeek(form({ week: MAR_7 })))).resolves.toBe(WEEKS_PATH);
    expect(await skippedOf(subscriptionId)).toEqual([MAR_7]);
  });

  /** Each option type's id → the id of its option named in `names`. */
  const choiceOf = (names: string[]): Record<string, string> =>
    Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options.find((option) => names.includes(option.name))?.id ?? "no such option"]));

  // February 14 would be the switch week unlocked; March 7, skipped, would be it if the rows were locked and switchWeek
  // were not told.
  it.each([OPEN, MAR_7])("AC4: a switch with valid picks, posted for %s, goes back with no Notice, and the picks are unchanged", async (week) => {
    const { memberId } = await lockedAda();
    const before = await services.repo.findSignupConfirmation(memberId, product.id);
    await expect(redirectOf(switchMeal(form({ week, ...choiceOf(["2 people", "Vegan"]) })))).resolves.toBe(ACCOUNT_PATH);
    expect(await services.repo.findSignupConfirmation(memberId, product.id)).toEqual(before);
  });
});

// Issue 219: Switch moved to the account page, so a switch past its cutoff goes back there, while Skip and Unskip stay
// on Upcoming weeks. The cutoff itself is issue 137's and 138's tests' above; here the one rule, the two landings.
describe("AC3 (issue 219) — where a refusal at the cutoff lands", () => {
  it("AC3: past the cutoff, a switch lands on /account?switchError=cutoff, and a skip and an unskip on /account/weeks?error=cutoff", async () => {
    const { subscriptionId } = await ada();
    const choices = Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[1]?.id ?? "no such option"]));
    await expect(redirectOf(switchMeal(form({ week: PAST_CUTOFF, ...choices }))).then(landing)).resolves.toEqual(SWITCH_CUTOFF_NOTICE);
    await expect(redirectOf(skipWeek(form({ week: PAST_CUTOFF }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
    await services.repo.skipWeek(subscriptionId, PAST_CUTOFF);
    await expect(redirectOf(unskipWeek(form({ week: PAST_CUTOFF }))).then(landing)).resolves.toEqual(CUTOFF_NOTICE);
  });
});

// Issue 260: a member who never joined has no week and no meal, so each post goes back with no error, the week posted past
// its cutoff or not; who counts as one is requireAccount's (../subscriber.test.ts). Switch on an open week is in issue 138's
// tests above. A cancelled member's posts are as they were: the cutoff Notice is theirs too.
describe("AC9 (issue 260) — a member with no active subscription", () => {
  const choices = () => Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[1]?.id ?? "no such option"]));

  it.each([
    ["skipWeek", "open", skipWeek, OPEN, WEEKS_PATH],
    ["skipWeek", "past its cutoff", skipWeek, PAST_CUTOFF, WEEKS_PATH],
    ["unskipWeek", "open", unskipWeek, OPEN, WEEKS_PATH],
    ["unskipWeek", "past its cutoff", unskipWeek, PAST_CUTOFF, WEEKS_PATH],
    ["switchMeal", "past its cutoff", switchMeal, PAST_CUTOFF, ACCOUNT_PATH],
  ] as const)("AC9: never joined, %s for a week %s goes back with no error, and nothing is written", async (_name, _when, action, week, back) => {
    const member = await services.repo.createMember({ email: "ada@example.com" });
    signIn(member.id);
    const withActor = vi.spyOn(services.repo, "withActor");
    await expect(redirectOf(action(form({ week, ...choices() })))).resolves.toBe(back);
    expect(withActor).not.toHaveBeenCalled();
  });

  it.each([
    ["skipWeek", skipWeek, CUTOFF_NOTICE],
    ["unskipWeek", unskipWeek, CUTOFF_NOTICE],
    ["switchMeal", switchMeal, SWITCH_CUTOFF_NOTICE],
  ] as const)("AC9: cancelled, %s for a week past its cutoff goes back with the cutoff Notice, as today, and nothing is written", async (_name, action, back) => {
    const { subscriptionId } = await ada();
    await services.repo.cancelSubscription(subscriptionId, NOW);
    const withActor = vi.spyOn(services.repo, "withActor");
    await expect(redirectOf(action(form({ week: PAST_CUTOFF, ...choices() }))).then(landing)).resolves.toEqual(back);
    expect(withActor).not.toHaveBeenCalled();
  });
});
