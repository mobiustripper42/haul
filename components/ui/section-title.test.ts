// Issue 322: SectionTitle, the one home for the section-title line the Supper Club page's every-week card opens with
// and each dish's name in DishRows. That the card uses it is app/supper-club/join-page.test.ts; its look is checked by hand.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf, textsOf } from "../../app/screen-test-helpers";
import { SectionTitle } from "./section-title";

const html = () => renderToStaticMarkup(createElement(SectionTitle, { children: "Every week" }));

describe("AC3 (issue 322) — SectionTitle", () => {
  it("AC3: it draws its text in one paragraph, not a heading", () => {
    expect(attributesOf(html(), "p")).toHaveLength(1);
    expect(textsOf(html())).toEqual(["Every week"]);
    expect(html()).not.toMatch(/<h[1-6]\b/);
  });
});
