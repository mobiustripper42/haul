// Issue 291, AC4: productKindLine, the one home of a product row's kind line and of its one-day-or-two choice. Its job is
// composing text, so what it hands the translator is asserted whole here: which line, and the values in it. The translator is
// a stand-in that returns the key and the values it was given, so the test reads the choice and the values, not the words
// (those are the hand-back's). The weekday names come from the product's first week; a season's first and last pickup days
// from `seasonPickupDays`, as month and day with the year on its own (app/csa/info-column.tsx).
import { describe, expect, it } from "vitest";
import type { MessageKey, Translator } from "@core/i18n.js";
import { monthDay } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { productKindLine } from "./product-row";

/** What the stand-in translator was asked for: the key and the values. */
type Asked = { key: MessageKey; values?: Record<string, string | number> };
const t: Translator = (key, values) => JSON.stringify({ key, values });
const asked = (line: string): Asked => (line === "" ? { key: "" as MessageKey } : (JSON.parse(line) as Asked));

const product = (over: Partial<ProductWithOptions>): ProductWithOptions => ({
  id: "product",
  name: "A product",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [],
  ...over,
});

describe("AC4 — productKindLine", () => {
  it("AC4: a weekly product picked up on two days is the weekly line with its first week's two weekdays", () => {
    // The Supper Club's days: the Sunday and the Monday after (offsets absent, 0 and 1); its first week is January 3, 2027.
    expect(asked(productKindLine(t, product({ firstPickupDate: "2027-01-03" })))).toEqual({
      key: "admin.products.weekly",
      values: { first: "Sunday", last: "Monday" },
    });
  });

  it("AC4: a weekly product picked up on one day is the one-day weekly line with that weekday", () => {
    expect(asked(productKindLine(t, product({ firstPickupDate: "2027-01-05", pickupFirstOffset: 2, pickupLastOffset: 2 })))).toEqual({
      key: "admin.products.weeklyOneDay",
      values: { day: "Tuesday" },
    });
  });

  it("AC4: a weekly product's weekdays are its first week's, read from its offsets", () => {
    expect(asked(productKindLine(t, product({ firstPickupDate: "2027-01-06", pickupFirstOffset: 3, pickupLastOffset: 5 })))).toEqual({
      key: "admin.products.weekly",
      values: { first: "Wednesday", last: "Friday" },
    });
  });

  // Picked up Tuesday and Thursday: the first week is May 30's, June 1 and 3; the last whose Thursday is on or before
  // October 31 is October 24's, so the last pickup day is Thursday, October 28.
  const TWO_DAY_SEASON = product({
    billing: "prepaid",
    firstPickupDate: "2027-06-01",
    lastPickupDate: "2027-10-31",
    pickupFirstOffset: 2,
    pickupLastOffset: 4,
  });

  it("AC4: a prepaid product picked up on two days is the season line, with both weekdays and the season's first and last pickup days", () => {
    const { key, values } = asked(productKindLine(t, TWO_DAY_SEASON));
    expect(key).toBe("admin.products.season");
    expect(values).toMatchObject({ firstDay: "Tuesday", lastDay: "Thursday", first: monthDay("2027-06-01", "en"), last: monthDay("2027-10-28", "en") });
    expect(Object.values(values ?? {}).map(String)).toContain("2027");
  });

  // Picked up Tuesdays: June 1 to Tuesday, October 26, 2027 (app/account/share-fixture.ts's season).
  it("AC4: a prepaid product picked up on one day is the one-day season line, with its weekday and the season's first and last pickup days", () => {
    const season = product({ billing: "prepaid", firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31", pickupFirstOffset: 2, pickupLastOffset: 2 });
    const { key, values } = asked(productKindLine(t, season));
    expect(key).toBe("admin.products.seasonOneDay");
    expect(values).toMatchObject({ day: "Tuesday", first: monthDay("2027-06-01", "en"), last: monthDay("2027-10-26", "en") });
    expect(Object.values(values ?? {}).map(String)).toContain("2027");
  });
});
