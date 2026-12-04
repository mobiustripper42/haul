// Issue 316: the employee discount's own rules, over an InMemoryRepository whose settings row is set with its test seam.
// The arithmetic (AC1) and who gets the percent (AC2) are owned here; every charge and every screen takes one accepted
// and one rejected case through them. "100 or more is the default" is wholeNumberSetting's (src/settings.test.ts), and
// here takes the one case through employeeDiscountPercent. The enrol step's SQL copy of the arithmetic is the
// repository contract's (src/adapters/charge-run-contract.ts).
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import {
  discountedCents,
  discountedProduct,
  employeeDiscountPercent,
  memberDiscountPercent,
  memberSignupConfirmation,
  withMemberPrice,
} from "./employee-discount.js";
import type { Member } from "./members.js";
import type { ProductInput, ProductWithOptions } from "./products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_DEFAULT } from "./settings.js";

/** The settings row's key, as the operator's SQL and the seed write it. */
const KEY = "employee_discount_percent";

const SUPPER_CLUB: ProductInput = {
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [
    {
      name: "How many people",
      position: 1,
      options: [
        { name: "Portioned for 4", priceCents: 7400, position: 1 },
        { name: "Portioned for 2", priceCents: 4200, position: 2 },
      ],
    },
    {
      name: "Which menu",
      position: 2,
      menuTexts: true,
      options: [
        { name: "Standard", priceCents: 0, position: 1 },
        { name: "Vegan", priceCents: 0, position: 2 },
      ],
    },
  ],
};

let repo: InMemoryRepository;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  repo = new InMemoryRepository();
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AC1 — discountedCents", () => {
  it.each([
    [7400, 10, 6660],
    [4200, 10, 3780],
    [1125, 10, 1013],
  ])("AC1: %i cents at %i percent is %i: the discount rounded down to a whole cent, taken off", (cents, percent, price) => {
    expect(discountedCents(cents, percent)).toBe(price);
  });

  it("AC1: a percent of 0 returns the cents unchanged", () => {
    expect(discountedCents(7400, 0)).toBe(7400);
  });
});

describe("AC2 — the percent is a setting", () => {
  it("AC2: a row of 15 is 15, and nothing is logged", async () => {
    repo.setSetting(KEY, "15");
    expect(await employeeDiscountPercent(repo)).toBe(15);
    expect(logged).not.toHaveBeenCalled();
  });

  it("AC2: with no row it is EMPLOYEE_DISCOUNT_PERCENT_DEFAULT, 10, and nothing is logged", async () => {
    expect(EMPLOYEE_DISCOUNT_PERCENT_DEFAULT).toBe(10);
    expect(await employeeDiscountPercent(repo)).toBe(EMPLOYEE_DISCOUNT_PERCENT_DEFAULT);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each(["ten", "100"])("AC2: a row of %j is the default, with one log line naming the key", async (value) => {
    repo.setSetting(KEY, value);
    expect(await employeeDiscountPercent(repo)).toBe(EMPLOYEE_DISCOUNT_PERCENT_DEFAULT);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(inspect(logged.mock.calls[0], { depth: 5 })).toContain(KEY);
  });
});

describe("AC2 — only employees get the percent", () => {
  const person = (over: Partial<Pick<Member, "employee" | "role">>) => ({ role: "member" as const, ...over });

  it.each([
    ["a marked member", 10, person({ employee: true })],
    ["an unmarked admin", 10, person({ role: "admin" })],
    ["an unmarked member", 0, person({ employee: false })],
    ["a member whose mark was never read", 0, person({})],
  ])("AC2: with the row at 10, memberDiscountPercent for %s is %i", async (_who, percent, member) => {
    repo.setSetting(KEY, "10");
    expect(await memberDiscountPercent(repo, member)).toBe(percent);
  });

  it("AC2: with the row at 15 it is 15 for an employee", async () => {
    repo.setSetting(KEY, "15");
    expect(await memberDiscountPercent(repo, person({ employee: true }))).toBe(15);
  });
});

describe("AC9, AC12 — discountedProduct", () => {
  it("AC9: each option's price goes through the percent; ids, names, positions and the product's own fields are as they were", () => {
    const product = repo.addProduct(SUPPER_CLUB);
    const [sizes, menus] = product.optionTypes;
    const discounted = discountedProduct(product, 10);
    expect(discounted).toEqual({
      ...product,
      optionTypes: [
        { ...sizes, options: sizes?.options.map((option, i) => ({ ...option, priceCents: [6660, 3780][i] })) },
        { ...menus, options: menus?.options.map((option) => ({ ...option, priceCents: 0 })) },
      ],
    });
  });

  it("AC9: the product it is handed keeps its full prices, which still price the signup and the switch", () => {
    const product = repo.addProduct(SUPPER_CLUB);
    const before: ProductWithOptions = structuredClone(product);
    discountedProduct(product, 10);
    expect(product).toEqual(before);
  });
});

describe("AC10, AC11 — withMemberPrice", () => {
  const confirmation = { subscriptionId: "SUBSCRIPTION", firstChargeCents: 6660, weeklyCents: 7400, pickupDate: "2027-01-03" };

  it("AC11: the weekly amount goes through the percent; the first charge, already what was charged, and the rest are kept", () => {
    expect(withMemberPrice(confirmation, 10)).toEqual({ ...confirmation, weeklyCents: 6660 });
  });

  it("AC11: at 0 the confirmation is as it was", () => {
    expect(withMemberPrice(confirmation, 0)).toEqual(confirmation);
  });
});

describe("AC10 — memberSignupConfirmation", () => {
  let product: ProductWithOptions;
  let member: Member;

  beforeEach(async () => {
    product = repo.addProduct(SUPPER_CLUB);
    member = await repo.saveAccount({ email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
    repo.setSetting(KEY, "10");
  });

  /** Ada's signup at the larger size, paid as an employee's: the first charge discounted, the weekly amount the full price. */
  const subscribe = async () => {
    const [sizes, menus] = product.optionTypes;
    const rows = await repo.savePendingSignup({
      memberId: member.id,
      productId: product.id,
      choices: { [sizes?.id ?? "no size type"]: sizes?.options[0]?.id ?? "no size", [menus?.id ?? "no menu type"]: menus?.options[0]?.id ?? "no menu" },
      firstChargeCents: 6660,
      weeklyCents: 7400,
      pickupDate: "2027-01-03",
      consentText: "I agree.",
      consentAt: new Date("2026-12-01T17:00:00.000Z"),
    });
    await repo.confirmSignupRows(rows.ledgerId, "PAYMENT_1", rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
  };

  const marked = async (on: boolean): Promise<Member> => {
    const found = await repo.setEmployee(member.id, on);
    if (!found) throw new Error("the member just saved is gone");
    return found;
  };

  it("AC10: for an employee it is findSignupConfirmation's, with the weekly amount discounted and the first charge as stored", async () => {
    await subscribe();
    const stored = await repo.findSignupConfirmation(member.id, product.id);
    expect(stored).toMatchObject({ firstChargeCents: 6660, weeklyCents: 7400 });
    expect(await memberSignupConfirmation(repo, await marked(true), product.id)).toEqual({ ...stored, weeklyCents: 6660 });
  });

  it("AC10: for a member who is not an employee it is findSignupConfirmation's as stored", async () => {
    await subscribe();
    const stored = await repo.findSignupConfirmation(member.id, product.id);
    expect(stored).not.toBeNull();
    expect(await memberSignupConfirmation(repo, await marked(false), product.id)).toEqual(stored);
  });

  it("AC10: with no signup it is null", async () => {
    expect(await memberSignupConfirmation(repo, await marked(true), product.id)).toBeNull();
  });
});
