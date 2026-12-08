// Issue 290: productLine composes a week row's product line: the catalog's product line with the product in bold
// (BoldValue, components/ui/bold-value.test.ts) when a meal is given, the product's name alone, bold, when not. Its two
// branches are read whole here; the pages that use it (./weeks/page.test.ts, ./weeks/history.test.ts) read the values.
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createTranslator } from "@core/i18n.js";
import { screenMarkup } from "../screen-test-helpers";
import { productLine } from "./product-line";

const t = createTranslator("en");

const PRODUCT = "Supper Club";
const MEAL = "2 people · Standard";

/** The line as drawn, each `strong` written as [its text] and every other tag left out. */
const drawn = (line: ReturnType<typeof productLine>): string =>
  screenMarkup(
    renderToStaticMarkup(createElement(Fragment, null, line))
      .replace(/<strong\b[^>]*>/g, "[")
      .replace(/<\/strong>/g, "]")
      .replace(/<[^>]*>/g, ""),
  );

describe("AC2 — productLine with a meal", () => {
  it("AC2: with a meal, it is the product line's sentence with the product in bold, once, and the meal plain", () => {
    const line = drawn(productLine(t, PRODUCT, MEAL));
    expect(line).toContain(`[${PRODUCT}]`);
    expect(line.split("[").length - 1).toBe(1);
    expect(line).toContain(MEAL);
    expect(line).not.toContain(`[${MEAL}]`);
    expect(line).toBe(t("account.weeks.productLine", { product: `[${PRODUCT}]`, meal: MEAL }));
  });
});

describe("AC4 — productLine with no meal", () => {
  it("AC4: with no meal, it is the product's name alone, in bold", () => {
    expect(drawn(productLine(t, PRODUCT))).toBe(`[${PRODUCT}]`);
  });

  it("AC4: a row with no meal reads the product name alone — an empty meal is no meal", () => {
    expect(drawn(productLine(t, PRODUCT, ""))).toBe(drawn(productLine(t, PRODUCT)));
    expect(drawn(productLine(t, PRODUCT, ""))).toBe(`[${PRODUCT}]`);
  });
});
