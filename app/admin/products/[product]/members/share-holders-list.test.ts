// Issue 292, AC2 and AC4: a season's list, `ShareHoldersList` rendered through react-dom/server with the people it is given and
// a stand-in for the words the page translates, so what is read is the list's own markup. What the page gives it (which
// people, in which words) is ./page-season.test.ts's. Vitest runs with no DOM, so what is read here is the list as it loads:
// the rows, the headers, the "Sort by" choices and what is absent. What typing and a click do is filterMembers', sortMembers'
// and nextSort's (src/member-list.test.ts), the same functions the Supper Club's list runs, and the hand-back's. The `paid`
// badge each stacked row carries is the same for every holder: it is checked at the hand-back, not here.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminMemberPath } from "@core/admin-paths.js";
import type { MemberRow } from "@core/member-list.js";
import { formatShortDate } from "@core/pickup-week.js";
import type { Subscriber } from "@core/ports/repository.js";
import type { DataTableColumn } from "../../../../../components/ui/data-table";
import { fill } from "../../../../fill";
import { attributesOf, textsOf } from "../../../../screen-test-helpers";
import { ShareHoldersList, type ShareHoldersListText } from "./share-holders-list";

// Issue 375: DataTable is the real one wrapped in a spy, so the markup is what it writes and the spy records the columns the
// list hands it.
const tables = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../../../../../components/ui/data-table", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../components/ui/data-table")>();
  const { createElement: create } = await import("react");
  return {
    ...actual,
    DataTable: function SpiedDataTable(props: Parameters<typeof actual.DataTable>[0]) {
      tables.push(props);
      return create(actual.DataTable, props);
    },
  };
});

beforeEach(() => {
  tables.length = 0;
});

const TEXT: ShareHoldersListText = {
  search: "Find a holder",
  searchPlaceholder: "Type to find",
  noMatch: 'None for "{q}"',
  columns: { name: "Who", email: "Mail", phone: "Ring", share: "Size", bought: "When" },
  sortBy: "Order by",
  boughtLine: "{size} on {date}",
  paid: "Settled",
};

/** Issue 291: the product the list is for; its member pages are under it. */
const PRODUCT_ID = "5c000000-0000-4000-8000-000000000292";

let made = 0;
const share = (over: Partial<Subscriber> = {}): Subscriber => ({
  subscriptionId: `subscription-${++made}`,
  memberId: `member-${made}`,
  firstName: "Rosa",
  lastName: "Bennett",
  email: "rosa@example.com",
  phone: "2165550187",
  options: [{ typeName: "Share size", optionName: "Full share" }],
  joinedDate: "2026-11-20",
  status: "active",
  refundOwed: false,
  cardDeclined: false,
  employee: false,
  role: "member",
  comped: false,
  ...over,
});

const ROSA = share();
const CHIDI = share({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", phone: "(216) 555-0142", options: [{ typeName: "Share size", optionName: "Half share" }], joinedDate: "2026-12-02" });
const MARCO = share({ firstName: "Marco", lastName: "Castillo", email: "marco@example.com", phone: "(440) 555-0123" });

/** Each subscription as a person holding only it. */
const alone = (...rows: Subscriber[]): MemberRow[] => rows.map((row) => ({ memberId: row.memberId, current: row, earlier: [] }));

const render = (rows: MemberRow[]) => renderToStaticMarkup(createElement(ShareHoldersList, { rows, text: TEXT, language: "en", productId: PRODUCT_ID }));

/** The table body's rows, each as its markup. */
const bodyRows = (html: string): string[] => {
  const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "";
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) => row);
};

/** The cells of each table row, each as its text. */
const tableRows = (html: string): string[][] =>
  bodyRows(html).map((row) => [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(([, cell = ""]) => textsOf(cell).join(" ")));

/** Each column header: its word, its aria-sort, and whether a button sorts it. */
const tableHeaders = (html: string) => {
  const head = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(html)?.[1] ?? "";
  return [...head.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)].map(([, attributes = "", cell = ""]) => ({
    word: textsOf(cell)[0],
    ariaSort: attributesOf(`<th${attributes}>`, "th")[0]?.["aria-sort"],
    sorts: attributesOf(cell, "button").length === 1,
  }));
};

/** The stacked rows' items, each as its markup. */
const stackedItems = (html: string): string[] => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => inner);

/** Each link in `markup`: where it goes and its text. */
const linksIn = (markup: string): { href: string; text: string }[] =>
  [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
    href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
    text: textsOf(inner).join(" "),
  }));

describe("AC2 — a holder's row", () => {
  it("AC2: a table row reads the name, email, phone, the size and the bought date", () => {
    expect(tableRows(render(alone(ROSA)))).toEqual([["Bennett, Rosa", "rosa@example.com", "(216) 555-0187", "Full share", formatShortDate("2026-11-20", "en")]]);
  });

  it("AC2: there is one table row and one stacked row for each person it is given", () => {
    const html = render(alone(ROSA, CHIDI, MARCO));
    expect(bodyRows(html)).toHaveLength(3);
    expect(stackedItems(html)).toHaveLength(3);
  });

  it("AC2: each name links to its holder's page under the product, in the table and on the stacked rows", () => {
    const html = render(alone(ROSA, CHIDI));
    const wanted = [
      [{ href: adminMemberPath(PRODUCT_ID, CHIDI.subscriptionId), text: "Abara, Chidi" }],
      [{ href: adminMemberPath(PRODUCT_ID, ROSA.subscriptionId), text: "Bennett, Rosa" }],
    ];
    expect(bodyRows(html).map(linksIn)).toEqual(wanted);
    expect(stackedItems(html).map(linksIn)).toEqual(wanted);
  });

  it("AC2: a stacked row carries the size and the bought date in its bought line, and the email and phone", () => {
    const [item = ""] = stackedItems(render(alone(CHIDI)));
    const text = textsOf(item).join(" ");
    expect(text).toContain(fill(TEXT.boughtLine, { size: "Half share", date: formatShortDate("2026-12-02", "en") }));
    expect(text).toContain("chidi@example.com");
    expect(text).toContain("(216) 555-0142");
  });
});

describe("AC4 — the list as it loads", () => {
  it("AC4: it opens sorted by name, ascending, whatever order the people come in", () => {
    expect(tableRows(render(alone(MARCO, ROSA, CHIDI))).map((row) => row[0])).toEqual(["Abara, Chidi", "Bennett, Rosa", "Castillo, Marco"]);
  });

  it("AC4: the columns are Name, Email, Phone, Share and Bought, and no Status", () => {
    const { name, email, phone, share: size, bought } = TEXT.columns;
    expect(tableHeaders(render(alone(ROSA))).map((header) => header.word)).toEqual([name, email, phone, size, bought]);
  });

  it("AC4: Name, Share and Bought have a sort button, Email and Phone do not; Name carries aria-sort ascending and the others none", () => {
    const headers = tableHeaders(render(alone(ROSA)));
    expect(headers.filter((header) => header.sorts).map((header) => header.word)).toEqual([TEXT.columns.name, TEXT.columns.share, TEXT.columns.bought]);
    expect(headers.filter((header) => header.sorts).map((header) => header.ariaSort)).toEqual(["ascending", "none", "none"]);
  });

  it("AC4: the Sort by select's choices are Name, Share and Bought, in that order", () => {
    const html = render(alone(ROSA));
    const select = /<select\b[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? "";
    expect([...select.matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/g)].map(([, label = ""]) => textsOf(label).join(" "))).toEqual([
      TEXT.columns.name,
      TEXT.columns.share,
      TEXT.columns.bought,
    ]);
    expect(textsOf(html)).toContain(TEXT.sortBy);
  });

  it("AC4: there is one search field, empty, holding the placeholder", () => {
    const html = render(alone(ROSA));
    const fields = attributesOf(html, "input").filter((input) => input.type === "search");
    expect(fields.map((field) => ({ placeholder: field.placeholder, value: field.value ?? "" }))).toEqual([{ placeholder: TEXT.searchPlaceholder, value: "" }]);
  });

  it("AC4: a person's earlier subscriptions are never drawn: one row each, no toggle and no Past button", () => {
    const THEN = share({ memberId: ROSA.memberId, status: "cancelled", joinedDate: "2025-11-02", email: "rosa.then@example.com" });
    const html = render([{ memberId: ROSA.memberId, current: ROSA, earlier: [THEN] }]);
    expect(bodyRows(html)).toHaveLength(1);
    expect(stackedItems(html)).toHaveLength(1);
    const buttons = attributesOf(html, "button");
    expect(buttons.filter((button) => button["aria-expanded"] !== undefined || button["aria-pressed"] !== undefined)).toEqual([]);
    expect(textsOf(html).join(" ")).not.toContain("rosa.then@example.com");
  });
});

// Issue 375, AC5: the phone never wraps. That a nowrap column's cells don't is DataTable's (components/ui/data-table.test.ts);
// here the list's phone column sets it.
describe("AC5 (issue 375) — the phone column", () => {
  it("AC5: the table's phone column sets nowrap", () => {
    render(alone(ROSA));
    const columns = (tables.at(-1)?.columns ?? []) as DataTableColumn[];
    expect(columns.find((column) => column.id === "phone")?.nowrap).toBe(true);
  });
});
