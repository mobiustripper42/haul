// Issue 285, AC3: `MealPickers` makes each priced option's detail from the catalog key it is given as `priceKey`, and from
// `supperClub.price` when given none. The choice is read by its catalog line (`t(key)`), so a rewording changes nothing
// here. The rest of the pickers (one per option type, the legend, names and values, no detail at 0 cents) is
// app/supper-club/page.test.ts's. It has no hooks, so it is called directly and read through its pickers' props.
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { createTranslator } from "@core/i18n.js";
import type { ProductWithOptions } from "@core/products.js";
import { OptionPicker } from "../components/ui/option-picker";
import { MealPickers } from "./meal-pickers";
import { findAll } from "./screen-test-helpers";

const t = createTranslator("en");

const PRODUCT: ProductWithOptions = {
  id: "season",
  name: "A season",
  cap: 300,
  firstPickupDate: "2027-06-01",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [
    {
      id: "size",
      name: "Share size",
      position: 1,
      options: [
        { id: "full", name: "Full share", priceCents: 79500, position: 1 },
        { id: "half", name: "Half share", priceCents: 39500, position: 2 },
      ],
    },
  ],
};

// Any catalog line with a {price} will do: `csa.price` is not in the catalog until this task writes it, and a key the
// catalog lacks throws in `t`.
const GIVEN_KEY = "supperClub.joinAndPay";

const detailsOf = (over: { priceKey?: typeof GIVEN_KEY } = {}) =>
  findAll(MealPickers({ product: PRODUCT, selected: {}, t, ...over }), OptionPicker).flatMap((picker) =>
    (picker.props as unknown as ComponentProps<typeof OptionPicker>).options.map((option) => option.detail),
  );

describe("AC3 — the price line's catalog key", () => {
  it("AC3: given a priceKey, each priced option's detail is that key's line with its whole-dollar price", () => {
    expect(detailsOf({ priceKey: GIVEN_KEY })).toEqual([t(GIVEN_KEY, { price: "$795" }), t(GIVEN_KEY, { price: "$395" })]);
  });

  it("AC3: given none, each priced option's detail is supperClub.price's line", () => {
    expect(detailsOf()).toEqual([t("supperClub.price", { price: "$795" }), t("supperClub.price", { price: "$395" })]);
  });
});
