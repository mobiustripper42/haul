// Issue 325, AC3: what MealPickers hands OptionPicker for each option, the join card on /supper-club and Switch on
// /account alike, both of which draw their pickers here. Read from the tree MealPickers returns: OptionPicker draws a
// `detail` it is given as the line under the radio's label, so the entry's `detail` is what the member sees there. The
// price line is the catalog's `supperClub.price`, picked for an option that costs more than 0. An option with both a price
// and a detail is not specified (Eric, 2026-12-04) and has no test.
import { describe, expect, it } from "vitest";
import { createTranslator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import type { ProductOption, ProductWithOptions } from "@core/products.js";
import { OptionPicker } from "../components/ui/option-picker";
import { MealPickers } from "./meal-pickers";
import { findAll } from "./screen-test-helpers";

const t = createTranslator("en");

const product = (options: ProductOption[]): ProductWithOptions => ({
  id: "product-1",
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [{ id: "type-1", name: "Which menu", position: 1, menuTexts: true, options }],
});

type Entry = { value: string; label: string; detail?: string };

/** The entry MealPickers hands OptionPicker for the option `id`. */
const entryFor = (options: ProductOption[], id: string): Entry | undefined =>
  findAll(MealPickers({ product: product(options), selected: {}, t }), OptionPicker)
    .flatMap((picker) => picker.props.options as Entry[])
    .find((entry) => entry.value === id);

describe("AC3 (issue 325) — MealPickers hands OptionPicker the option's second word", () => {
  it("AC3: an option that costs 0 and has a detail is handed that detail", () => {
    const options: ProductOption[] = [
      { id: "option-plants", name: "Plants", priceCents: 0, position: 1, detail: "Vegan" },
      { id: "option-everything", name: "Everything", priceCents: 0, position: 2, detail: "Non-Vegan" },
    ];
    expect(entryFor(options, "option-plants")?.detail).toBe("Vegan");
    expect(entryFor(options, "option-everything")?.detail).toBe("Non-Vegan");
  });

  it("AC3: an option that costs more than 0 and has no detail still carries its price line", () => {
    const options: ProductOption[] = [{ id: "option-four", name: "Portioned for 4", priceCents: 7400, position: 1, detail: null }];
    expect(entryFor(options, "option-four")?.detail).toBe(t("supperClub.price", { price: formatUsdWhole(7400) }));
  });

  it.each([
    ["null", null],
    ["absent", undefined],
  ])("AC3: an option that costs 0 with its detail %s has no detail", (_what, detail) => {
    const option: ProductOption = { id: "option-plain", name: "Plain", priceCents: 0, position: 1 };
    if (detail !== undefined) option.detail = detail;
    const entry = entryFor([option], "option-plain");
    expect(entry, "MealPickers hands OptionPicker an entry for the option").toBeDefined();
    expect(entry?.detail).toBeUndefined();
  });
});
