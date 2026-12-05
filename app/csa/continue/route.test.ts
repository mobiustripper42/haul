// Issue 285, AC1, AC2 and AC6: GET /csa/continue, the buy card's GET form target signed out. It finds the season through
// `findSeason` and hands the request to `continueToAccount`, which owns the choice on `next` (tested through the Supper
// Club's route, app/supper-club/continue/route.test.ts) and `resolveChoices`, which owns the pick fallback
// (src/choices.test.ts). Here: its own return path and start pages, one fallback case, and Not Found with no season.
// `next/headers` is faked, `redirect` and `notFound` throw as the real ones do, the composition root hands out an
// InMemoryRepository, and the clock is faked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { emptyRequest } from "../../next-headers-fake";
import { GET } from "./route";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({ repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository }));
vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
// `notFound` throws as the real one does, so a test can tell it from a redirect.
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("/csa/continue has no reason to send email");
  },
  getSessionSecret: () => "test-session-secret-that-is-long-enough-0123456789",
  getSiteUrl: () => "https://members.example.test",
}));

const RETURN_TO = "ocf_return_to";

// 2026-12-03 in Cleveland: before the season's last pickup date.
const TODAY = new Date("2026-12-03T17:00:00.000Z");

const WEEKLY: ProductInput = {
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [{ name: "Size", position: 1, options: [{ name: "2 person", priceCents: 5000, position: 1 }] }],
};
const SEASON: ProductInput = {
  name: "A season",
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
        { name: "Full share", priceCents: 79500, position: 1 },
        { name: "Half share", priceCents: 39500, position: 2 },
      ],
    },
  ],
};

let season: ProductWithOptions;

// An id the product lacks reads as a string that matches nothing, so a test fails on what it asserts.
const typeId = () => season.optionTypes[0]?.id ?? "no-such-type";
const optionId = (option: number) => season.optionTypes[0]?.options[option]?.id ?? "no-such-option";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  services.repo.addProduct(WEEKLY);
  season = services.repo.addProduct(SEASON);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Where the route sent the request: a redirect's URL, "not found", or "no answer" when it returned normally. */
async function outcomeOf(query: string): Promise<{ redirect: string } | "not found" | "no answer"> {
  try {
    await GET(new Request(`http://localhost:4000/csa/continue?${query}`));
  } catch (e) {
    const caught = e as { redirectTo?: unknown; notFound?: unknown } | null;
    if (typeof caught?.redirectTo === "string") return { redirect: caught.redirectTo };
    if (caught?.notFound === true) return "not found";
    throw e;
  }
  return "no answer";
}

const returnPaths = () => request.current.sets.filter((cookie) => cookie.name === RETURN_TO).map((cookie) => cookie.value);

describe("AC6 — continue keeps the pick and sends the visitor to the full account pages", () => {
  it("AC6: next=create-account sets the return path to /csa with the pick, and redirects to /create-account", async () => {
    expect(await outcomeOf(`${typeId()}=${optionId(1)}&next=create-account`)).toEqual({ redirect: "/create-account" });
    expect(returnPaths()).toEqual([`/csa?${typeId()}=${optionId(1)}`]);
  });

  it("AC6: next=sign-in sets the same return path, and redirects to /sign-in", async () => {
    expect(await outcomeOf(`${typeId()}=${optionId(1)}&next=sign-in`)).toEqual({ redirect: "/sign-in" });
    expect(returnPaths()).toEqual([`/csa?${typeId()}=${optionId(1)}`]);
  });

  it("AC6: a pick that is not an option of the type is carried as the type's first option", async () => {
    await outcomeOf(`${typeId()}=not-an-option&next=sign-in`);
    expect(returnPaths()).toEqual([`/csa?${typeId()}=${optionId(0)}`]);
  });
});

describe("AC2 — with no season to show, it is Not Found", () => {
  it("AC2: after the season's last pickup date in Cleveland it calls notFound()", async () => {
    vi.setSystemTime(new Date("2027-11-15T17:00:00.000Z"));
    expect(await outcomeOf(`${typeId()}=${optionId(1)}&next=create-account`)).toBe("not found");
  });
});
