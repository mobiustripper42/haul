// Issue 285, AC1 and AC4: the season `/csa` shows and its pickup days, in the core. `currentSeason` owns which product is
// the season (found by `billing`, never by name: DEC-064) and its edge cases; the page and `/csa/continue` each get one
// found case and one Not Found case through `findSeason` (app/csa/season.test.ts, app/csa/page.test.ts,
// app/csa/continue/route.test.ts). `seasonPickupDays` owns the season's first week and last pickup day (DEC-065).
import { describe, expect, it } from "vitest";
import type { ProductWithOptions } from "./products.js";
import { currentSeason, seasonPickupDays } from "./season.js";

let ids = 0;

/** A product with no option types: neither function reads them. */
const product = (over: Partial<ProductWithOptions>): ProductWithOptions => ({
  id: `product-${++ids}`,
  name: "A product",
  cap: 50,
  firstPickupDate: "2027-06-01",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  billing: "weekly",
  lastPickupDate: null,
  pickupFirstOffset: 0,
  pickupLastOffset: 1,
  optionTypes: [],
  ...over,
});

const weekly = () => product({ name: "Supper Club", firstPickupDate: "2027-01-03" });
const prepaid = (over: Partial<ProductWithOptions> = {}) =>
  product({ name: "Summer CSA 2027", billing: "prepaid", firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31", ...over });

const TODAY = "2026-12-03";

describe("AC1 — currentSeason: the season charged up front", () => {
  it("AC1: of a weekly product and one prepaid product that has not ended, it is the prepaid one", () => {
    const season = prepaid();
    expect(currentSeason([weekly(), season], TODAY)?.id).toBe(season.id);
  });

  it("AC1: it is found by billing, never by name: a prepaid product called Supper Club beside a weekly one called Summer CSA 2027", () => {
    const season = prepaid({ name: "Supper Club" });
    const other = product({ name: "Summer CSA 2027", billing: "weekly", lastPickupDate: "2027-10-31" });
    expect(currentSeason([other, season], TODAY)?.id).toBe(season.id);
  });

  it("AC1: a season whose last pickup date is today is still shown", () => {
    const season = prepaid({ lastPickupDate: "2027-10-31" });
    expect(currentSeason([weekly(), season], "2027-10-31")?.id).toBe(season.id);
  });

  it.each([
    ["listed later first", (early: ProductWithOptions, late: ProductWithOptions) => [late, early]],
    ["listed earlier first", (early: ProductWithOptions, late: ProductWithOptions) => [early, late]],
  ])("AC1: of two prepaid products that have not ended, the earlier firstPickupDate is shown, %s", (_order, list) => {
    const early = prepaid({ name: "Z season", firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31" });
    const late = prepaid({ name: "A season", firstPickupDate: "2027-11-02", lastPickupDate: "2028-02-29" });
    expect(currentSeason([weekly(), ...list(early, late)], TODAY)?.id).toBe(early.id);
  });

  it("AC1: a season that has ended does not win on its earlier firstPickupDate: the one still running is shown", () => {
    const ended = prepaid({ firstPickupDate: "2026-06-02", lastPickupDate: "2026-10-27" });
    const running = prepaid({ firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31" });
    expect(currentSeason([ended, running], TODAY)?.id).toBe(running.id);
  });

  it("AC2: with no prepaid product there is none", () => {
    expect(currentSeason([weekly(), product({ name: "Another weekly" })], TODAY)).toBeNull();
  });

  it("AC2: with only a prepaid product whose last pickup date was yesterday there is none", () => {
    expect(currentSeason([weekly(), prepaid({ lastPickupDate: "2027-10-31" })], "2027-11-01")).toBeNull();
  });
});

describe("AC4 — seasonPickupDays: the season's dates from the product's row", () => {
  it("AC4: June 1 to October 31 2027, picked up on day 2 only: first and firstWeekLast June 1, last October 26", () => {
    expect(seasonPickupDays(prepaid({ pickupFirstOffset: 2, pickupLastOffset: 2 }))).toEqual({
      first: "2027-06-01",
      firstWeekLast: "2027-06-01",
      last: "2027-10-26",
    });
  });

  it("AC4: the same dates picked up on days 5 to 7: first June 4, firstWeekLast June 6, last October 31", () => {
    expect(seasonPickupDays(prepaid({ pickupFirstOffset: 5, pickupLastOffset: 7 }))).toEqual({
      first: "2027-06-04",
      firstWeekLast: "2027-06-06",
      last: "2027-10-31",
    });
  });

  it("AC4: with no lastPickupDate it is null", () => {
    expect(seasonPickupDays(prepaid({ lastPickupDate: null, pickupFirstOffset: 2, pickupLastOffset: 2 }))).toBeNull();
  });
});
