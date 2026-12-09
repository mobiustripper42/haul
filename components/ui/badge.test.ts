// Issue 145, AC1: Badge's declined kind, the account home's "Card declined" in the Active badge's slot. Its word is
// the screen's (app/account/page.test.ts); here, its look: the danger pairing, and an icon so it reads without colour.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf, textsOf, utilitiesOf } from "../../app/screen-test-helpers";
import { Badge, type BadgeKind } from "./badge";

const html = () => renderToStaticMarkup(createElement(Badge, { kind: "declined", children: "Card declined" }));

describe("AC1 (issue 145) — Badge's declined kind", () => {
  it("AC1: it draws its word beside an icon hidden from screen readers, so it reads without colour", () => {
    expect(textsOf(html())).toEqual(["Card declined"]);
    expect(attributesOf(html(), "svg").map((svg) => svg["aria-hidden"])).toEqual(["true"]);
  });

  it("AC1: it is the danger text on the danger-soft fill", () => {
    expect(utilitiesOf(attributesOf(html(), "span")[0]?.class)).toEqual(expect.arrayContaining(["bg-danger-soft", "text-danger"]));
  });
});

// Issue 322, AC5: the menu kind, the sample week's Herbivore and Omnivore marks: the plain outline with no icon, as the
// employee kind is drawn. That DishRows draws a mark with it is components/ui/dish-rows.test.ts.
describe("AC5 (issue 322) — Badge's menu kind", () => {
  const badge = (kind: BadgeKind) => renderToStaticMarkup(createElement(Badge, { kind, children: "Herbivore" }));

  it("AC5: it draws its word with no icon, in the employee kind's plain outline", () => {
    expect(textsOf(badge("menu"))).toEqual(["Herbivore"]);
    expect(attributesOf(badge("menu"), "svg")).toEqual([]);
    expect(attributesOf(badge("menu"), "span")[0]?.class).toBe(attributesOf(badge("employee"), "span")[0]?.class);
  });
});
