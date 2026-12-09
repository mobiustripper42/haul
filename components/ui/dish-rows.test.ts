// Issue 322: DishRows, the sample week's labelled rows of dishes (AC4, AC5). Which rows the Supper Club page hands it is
// app/supper-club/join-page.test.ts; here, what it draws from the rows it is given. Its marks are read as the Badge
// elements it draws, through every component it calls but Badge; its look and widths are checked by hand (AC9).
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findAll, textsOf } from "../../app/screen-test-helpers";
import { Badge } from "./badge";
import { DishRows } from "./dish-rows";

type Rows = Parameters<typeof DishRows>[0]["rows"];

const html = (rows: Rows) => renderToStaticMarkup(createElement(DishRows, { rows }));

/** The tree DishRows draws, with every component it calls drawn out but Badge, so the Badges it draws can be read. */
function drawn(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(drawn);
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (typeof node.type === "function" && node.type !== Badge) return drawn((node.type as (props: unknown) => ReactNode)(node.props));
  return { ...node, props: { ...node.props, children: drawn(node.props.children as ReactNode) } } as ReactElement;
}

const badgesOf = (rows: Rows) => findAll(drawn(createElement(DishRows, { rows })), Badge).map((badge) => badge.props);

describe("AC4 (issue 322) — DishRows shows each row's kind and its dishes", () => {
  it("AC4: it shows each row's kind, then each of its dishes' name and description, row after row", () => {
    const rows: Rows = [
      { kind: "Kind one", dishes: [{ name: "Name one", description: "Description one" }] },
      { kind: "Kind two", dishes: [{ name: "Name two", description: "Description two" }] },
    ];
    expect(textsOf(html(rows))).toEqual(["Kind one", "Name one", "Description one", "Kind two", "Name two", "Description two"]);
  });
});

describe("AC5 (issue 322) — DishRows' marks and missing descriptions", () => {
  it("AC5: a dish's mark is a Badge of kind menu holding the mark, and a dish with no mark has no Badge", () => {
    const rows: Rows = [
      { kind: "Kind one", dishes: [{ mark: "Mark A", name: "Name A", description: "Description A" }, { mark: "Mark B", name: "Name B" }] },
      { kind: "Kind two", dishes: [{ name: "Name C", description: "Description C" }] },
    ];
    expect(badgesOf(rows)).toEqual([
      { kind: "menu", children: "Mark A" },
      { kind: "menu", children: "Mark B" },
    ]);
  });

  it("AC5: a dish with no description draws no element for one", () => {
    const markup = html([{ kind: "Kind", dishes: [{ name: "Name one", description: "Description one" }, { name: "Name two" }] }]);
    expect(textsOf(markup)).toEqual(["Kind", "Name one", "Description one", "Name two"]);
    expect(markup.match(/<(\w+)\b[^>]*><\/\1>/g) ?? []).toEqual([]);
  });
});
