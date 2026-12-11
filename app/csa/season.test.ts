// Issue 285, AC1 and AC2: `findSeason`, the season `/csa` and `/csa/continue` show: `currentSeason` (src/season.test.ts,
// which owns the rule's edges) over the repository's products, at today in Cleveland, which this function owns. The
// composition root hands out an InMemoryRepository; the clock is faked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { findSeason } from "./season";

const services = vi.hoisted(() => ({ repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository }));
vi.mock("../services", () => ({ getRepository: () => services.repo }));

const product = (over: Partial<ProductInput>): ProductInput => ({
  name: "A product",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [{ name: "Size", position: 1, options: [{ name: "One", priceCents: 1000, position: 1 }] }],
  ...over,
});

let season: ProductWithOptions;

beforeEach(() => {
  services.repo = new InMemoryRepository();
  services.repo.addProduct(product({ name: "Supper Club", billing: "weekly" }));
  season = services.repo.addProduct(
    product({ name: "A season", billing: "prepaid", firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31", pickupFirstOffset: 2, pickupLastOffset: 2 }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AC1, AC2 — findSeason reads today in Cleveland", () => {
  // 03:30 UTC on November 1 is still 23:30 on October 31 in Cleveland (EDT, UTC−4): the season's last pickup day.
  it("AC1: late on the last pickup date in Cleveland, already the next day in UTC, the season is found", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-11-01T03:30:00.000Z") });
    expect((await findSeason())?.id).toBe(season.id);
  });

  // 04:00 UTC on November 1 is midnight in Cleveland: the day after the last pickup date.
  it("AC2: from midnight after the last pickup date in Cleveland there is none", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-11-01T04:00:00.000Z") });
    expect(await findSeason()).toBeNull();
  });
});
