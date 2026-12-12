// Issue 375, AC5: a DataTable column that sets `nowrap` keeps each of its body cells on one line — the person's row and
// their earlier-subscription (`under`) lines, not the footer. DataTable is the one home of the rule; each list is tested
// only for its phone column setting it. Read as each cell's class tokens, since the criterion names `whitespace-nowrap`.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataTable, type DataTableColumn } from "./data-table";

const NOWRAP = "whitespace-nowrap";

/** Name first, then a column that sets nowrap, then one that doesn't. */
const COLUMNS: DataTableColumn[] = [
  { id: "name", label: "Name" },
  { id: "phone", label: "Phone", nowrap: true },
  { id: "meal", label: "Meal" },
];

const html = renderToStaticMarkup(
  createElement(DataTable, {
    columns: COLUMNS,
    rows: [
      { id: "rosa", cells: ["Bennett, Rosa", "(216) 555-0187", "2 people · Vegan"], under: [{ id: "rosa-earlier", cells: ["", "(216) 555-0100", "3–4 people · Standard"] }] },
      { id: "chidi", cells: ["Abara, Chidi", "(216) 555-0142", "2 people · Standard"] },
    ],
    footer: ["Total", "2", "2"],
  }),
);

/** The class tokens of each `<td>` in `section`, row by row. */
const cellClasses = (section: "tbody" | "tfoot"): string[][] => {
  const inner = new RegExp(`<${section}\\b[^>]*>([\\s\\S]*?)</${section}>`).exec(html)?.[1] ?? "";
  return [...inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) =>
    [...row.matchAll(/<td\b[^>]*?class="([^"]*)"/g)].map(([, classes = ""]) => classes),
  );
};

/** For column `at`, whether each body row's cell (people's rows and earlier lines, in order) carries `whitespace-nowrap`. */
const nowrapIn = (section: "tbody" | "tfoot", at: number): boolean[] => cellClasses(section).map((row) => (row[at] ?? "").split(/\s+/).includes(NOWRAP));

describe("AC5 (issue 375) — a nowrap column's body cells", () => {
  it("AC5: every body cell of a column that sets nowrap, on a person's row and on an earlier line, is whitespace-nowrap", () => {
    expect(nowrapIn("tbody", 1)).toEqual([true, true, true]);
  });

  it("AC5: a column that sets nothing, after the first, has no whitespace-nowrap cell", () => {
    expect(nowrapIn("tbody", 2)).toEqual([false, false, false]);
  });

  it("AC5: the footer's cell under a nowrap column is not whitespace-nowrap", () => {
    expect(nowrapIn("tfoot", 1)).toEqual([false]);
  });

  it("AC5: the first column's rows stay whitespace-nowrap without setting nowrap", () => {
    expect(nowrapIn("tbody", 0).filter((_, n) => n !== 1)).toEqual([true, true]);
  });
});
