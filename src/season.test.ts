// Issue 285, AC1 and AC4: the season `/csa` shows and its pickup days, in the core. `currentSeason` owns which product is
// the season (found by `billing`, never by name: DEC-064) and its edge cases; the page and `/csa/continue` each get one
// found case and one Not Found case through `findSeason` (app/csa/season.test.ts, app/csa/page.test.ts,
// app/csa/continue/route.test.ts). `seasonPickupDays` owns the season's first week and last pickup day (DEC-065).
import { describe, expect, it } from "vitest";
import type { ProductWithOptions } from "./products.js";
import { currentSeason, onSale, seasonLastWeek, seasonPickupDays } from "./season.js";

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

// Issue 286, AC10: the season's last week, the one home of the last-Sunday arithmetic that seasonPickupDays and onSale
// both use (the ruling of 2026-12-07). Its edges are owned here; onSale's guard below takes one case each way through it.
describe("AC10 (issue 286) — seasonLastWeek", () => {
  it.each([
    ["day 2 only, last pickup date Sunday October 31", "2027-10-24", 2, 2, "2027-10-31"],
    ["days 5 to 7, last pickup date Sunday October 31", "2027-10-24", 5, 7, "2027-10-31"],
    ["days 5 to 7, last pickup date Saturday October 30, which October 24's week ends after", "2027-10-17", 5, 7, "2027-10-30"],
    ["day 2 only, last pickup date Tuesday October 26, that week's own pickup day", "2027-10-24", 2, 2, "2027-10-26"],
  ])("AC10: picked up on %s, the last week is %s's", (_what, sunday, first, last, lastPickupDate) => {
    expect(seasonLastWeek(prepaid({ pickupFirstOffset: first, pickupLastOffset: last, lastPickupDate }))).toBe(sunday);
  });

  it("AC10: with no lastPickupDate it is null", () => {
    expect(seasonLastWeek(prepaid({ lastPickupDate: null, pickupFirstOffset: 2, pickupLastOffset: 2 }))).toBeNull();
  });
});

// Issue 286, AC8–AC10: whether the season is on sale. `salesState`'s own edges are src/products.test.ts's (issue 282, AC6);
// here one case each way shows onSale uses it. The guard's edges are owned here: the season's last week is the one
// `seasonPickupDays` works out (the latest week whose last pickup day is on or before `lastPickupDate`), and a first
// pickup after it is closed. The page and signUp each get one not_open and one closed case through it.
describe("AC8–AC10 (issue 286) — onSale", () => {
  /** Picked up on day 2 only, June 1 to October 31 2027: its last week is October 24's, picked up Tuesday October 26. */
  const tuesdays = (over: Partial<ProductWithOptions> = {}) => prepaid({ pickupFirstOffset: 2, pickupLastOffset: 2, ...over });
  /** Before the cutoff of October 24's week (the end of Monday October 18 in Cleveland): the first pickup is that week's. */
  const BEFORE_LAST_CUTOFF = new Date("2027-10-18T16:00:00.000Z");
  /** After it: the first pickup is October 31's week, picked up Tuesday November 2. */
  const AFTER_LAST_CUTOFF = new Date("2027-10-19T16:00:00.000Z");

  it("AC10: a first pickup in the season's last week is open", () => {
    expect(onSale(tuesdays(), BEFORE_LAST_CUTOFF, [])).toBe("open");
  });

  it("AC10: a first pickup in the week after the last is closed, though that week's Sunday is the last pickup date", () => {
    expect(onSale(tuesdays(), AFTER_LAST_CUTOFF, [])).toBe("closed");
  });

  it("AC10: picked up on days 5 to 7 with a last pickup date of Saturday October 30, October 24's week, whose Sunday is after it, is closed", () => {
    expect(onSale(prepaid({ pickupFirstOffset: 5, pickupLastOffset: 7, lastPickupDate: "2027-10-30" }), BEFORE_LAST_CUTOFF, [])).toBe("closed");
  });

  it("AC10: the changed weeks count: with the last week closed, a first pickup before its cutoff falls after the season and is closed", () => {
    const closed = { weekOf: "2027-10-24", closedAt: new Date("2027-09-01T12:00:00.000Z"), note: "Farm closed", firstDay: null, lastDay: null };
    expect(onSale(tuesdays(), BEFORE_LAST_CUTOFF, [closed])).toBe("closed");
  });

  it("AC10: a product with no last pickup date is never closed by the guard", () => {
    expect(onSale(product({ name: "Supper Club", firstPickupDate: "2027-01-03", lastPickupDate: null }), new Date("2030-06-01T16:00:00.000Z"), [])).toBe("open");
  });

  it("AC8: a sales window that opens after now is not_open", () => {
    expect(onSale(tuesdays({ salesOpen: new Date("2027-03-01T14:00:00.000Z") }), new Date("2027-02-01T14:00:00.000Z"), [])).toBe("not_open");
  });

  it("AC9: a sales window that closed before now is closed, with the first pickup well inside the season", () => {
    expect(onSale(tuesdays({ salesClose: new Date("2027-03-01T14:00:00.000Z") }), new Date("2027-04-01T14:00:00.000Z"), [])).toBe("closed");
  });
});
