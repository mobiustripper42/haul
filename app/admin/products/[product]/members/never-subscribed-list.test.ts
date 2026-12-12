// Issue 263, AC7 and AC8: the never-subscribed card, `NeverSubscribedList` rendered through react-dom/server with the rows
// it is given and a stand-in for the words the page translates, so what is read is the card's own markup. Who is in the
// rows, and their order, is listUnsubscribedMembers' (src/adapters/signup-contract.ts); what the page gives the card is
// app/admin/page.test.ts's. `Badge` is the real one wrapped in a spy, so the markup is what it writes and the spy records
// the kind it was given.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UnsubscribedMember } from "@core/ports/repository.js";
import { Card } from "../../../../../components/ui/card";
import { DataTable, type DataTableColumn } from "../../../../../components/ui/data-table";
import { RowList } from "../../../../../components/ui/row-list";
import { fill } from "../../../../fill";
import { adminAccountPath } from "../../../../paths";
import { attributesOf, findAll, textsOf } from "../../../../screen-test-helpers";
import { PersonBadge } from "../../../person-badge";
import { NeverSubscribedList, type NeverSubscribedText } from "./never-subscribed-list";

/** The props each Badge was rendered with, in order. */
const badges = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../../../../../components/ui/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../components/ui/badge")>();
  const { createElement: create } = await import("react");
  return {
    ...actual,
    Badge: function SpiedBadge(props: Parameters<typeof actual.Badge>[0]) {
      badges.push(props);
      return create(actual.Badge, props);
    },
  };
});

beforeEach(() => {
  badges.length = 0;
});

const TEXT: NeverSubscribedText = {
  title: "Not yet in",
  intro: "Accounts with no meal",
  empty: "All in",
  columns: { name: "Who", email: "Mail", phone: "Ring", accountMade: "Since" },
  notConfirmed: "Unchecked",
  accountMadeLine: "Here since {date}",
  employee: "Staff",
  admin: "Boss",
};

let made = 0;
const member = (over: Partial<UnsubscribedMember> = {}): UnsubscribedMember => ({
  memberId: `member-${++made}`,
  firstName: "Rosa",
  lastName: "Bennett",
  email: "rosa@example.com",
  phone: "2165550187",
  createdDate: "2026-11-23",
  confirmed: true,
  employee: false,
  role: "member",
  ...over,
});

const ROSA = member();
const CHIDI = member({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", phone: "4405550123", createdDate: "2026-11-02" });
const LINH = member({ firstName: "Linh", lastName: "Dang", email: "linh@example.com", phone: "2165550166", createdDate: "2026-10-30", confirmed: false });

const props = (rows: UnsubscribedMember[]) => ({ rows, text: TEXT, language: "en" as const });
const render = (rows: UnsubscribedMember[]) => renderToStaticMarkup(createElement(NeverSubscribedList, props(rows)));

/** The cells of each table body row, each as its text. */
const tableRows = (html: string): string[][] => {
  const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "";
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) =>
    [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(([, cell = ""]) => textsOf(cell).join(" ")),
  );
};

/** The stacked rows' items, each as its runs of text. */
const stackedRows = (html: string): string[][] => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => textsOf(inner));

describe("AC7 — the never-subscribed card's rows", () => {
  it("AC7: each table row is the name, the email, the phone and the date the account was made, in the order given", () => {
    expect(tableRows(render([ROSA, CHIDI]))).toEqual([
      ["Bennett, Rosa", "rosa@example.com", "(216) 555-0187", "Nov 23"],
      ["Abara, Chidi", "chidi@example.com", "(440) 555-0123", "Nov 2"],
    ]);
  });

  it("AC7: a member with no name and no phone has empty cells, not the word null", () => {
    expect(tableRows(render([member({ firstName: null, lastName: null, phone: null, email: "ada@example.com" })]))).toEqual([["", "ada@example.com", "", "Nov 23"]]);
  });

  it("AC7: each stacked row is the name, then the account line with its date, then the email and phone, in the order given", () => {
    expect(stackedRows(render([ROSA, CHIDI]))).toEqual([
      ["Bennett, Rosa", fill(TEXT.accountMadeLine, { date: "Nov 23" }), "rosa@example.com · (216) 555-0187"],
      ["Abara, Chidi", fill(TEXT.accountMadeLine, { date: "Nov 2" }), "chidi@example.com · (440) 555-0123"],
    ]);
  });

  it("AC7: an unconfirmed member carries the unconfirmed badge, after the email in the table and beside the name on the stacked row; a confirmed one carries none", () => {
    const html = render([ROSA, LINH]);
    expect(tableRows(html).map((row) => row[1])).toEqual(["rosa@example.com", `linh@example.com ${TEXT.notConfirmed}`]);
    expect(stackedRows(html).map((row) => row.slice(0, 2))).toEqual([
      ["Bennett, Rosa", fill(TEXT.accountMadeLine, { date: "Nov 23" })],
      ["Dang, Linh", TEXT.notConfirmed],
    ]);
    expect(badges.map((badge) => ({ kind: badge.kind, children: badge.children }))).toEqual([
      { kind: "unconfirmed", children: TEXT.notConfirmed },
      { kind: "unconfirmed", children: TEXT.notConfirmed },
    ]);
  });

  it("AC7, AC8: with rows, the card holds no empty line", () => {
    expect(textsOf(render([ROSA]))).not.toContain(TEXT.empty);
  });
});

describe("AC8 — the never-subscribed card with nobody in it", () => {
  it("AC8: it has no rows, in the table or stacked, and the empty line in their place", () => {
    const html = render([]);
    expect(tableRows(html)).toEqual([]);
    expect(stackedRows(html)).toEqual([]);
    expect(textsOf(html)).toContain(TEXT.empty);
  });

  it("AC8: the card stays: it is drawn in its Card, with or without rows", () => {
    expect(findAll(NeverSubscribedList(props([])), Card)).toHaveLength(1);
    expect(findAll(NeverSubscribedList(props([ROSA])), Card)).toHaveLength(1);
  });
});

// Issue 315, AC5: each name links to the person's admin page, in the table and on the stacked rows. The address is
// adminAccountPath's (app/paths.test.ts).
describe("AC5 (issue 315) — each name links to the person's admin page", () => {
  /** The links in `markup`: where each goes and its text. */
  const linksIn = (markup: string): { href: string; text: string }[] =>
    [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
      href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
      text: textsOf(inner).join(" "),
    }));
  /** Each table body row's name cell, as its markup. */
  const nameCells = (html: string): string[] => {
    const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "";
    return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) => /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/.exec(row)?.[1] ?? "");
  };
  /** Each stacked row, as its markup. */
  const stackedItems = (html: string): string[] => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => inner);

  it("AC5: each name, in the table's name cell and on its stacked row, is the one link there, to adminAccountPath of its member id", () => {
    const html = render([ROSA, CHIDI]);
    const wanted = [[{ href: adminAccountPath(ROSA.memberId), text: "Bennett, Rosa" }], [{ href: adminAccountPath(CHIDI.memberId), text: "Abara, Chidi" }]];
    expect(nameCells(html).map(linksIn)).toEqual(wanted);
    expect(stackedItems(html).map(linksIn)).toEqual(wanted);
  });
});

// Issue 315, AC11: an employee carries the Employee badge after the name in the table and in the stacked row's badge
// slot. Who counts is isEmployee's (src/members.test.ts) and the badge is PersonBadge's (app/admin/person-badge.test.ts);
// here one person it accepts and one it refuses go through the card.
describe("AC11 (issue 315) — the Employee badge", () => {
  const MARKED = member({ firstName: "Linh", lastName: "Dang", email: "linh@example.com", confirmed: false, employee: true });

  it("AC11: a marked member has the badge after the name in the table's name cell; an unmarked one has none anywhere in the row", () => {
    const [rosa = [], linh = []] = tableRows(render([ROSA, MARKED]));
    expect(linh[0]).toBe(`Dang, Linh ${TEXT.employee}`);
    expect(linh.slice(1).join(" ")).not.toContain(TEXT.employee);
    expect(rosa.join(" ")).not.toContain(TEXT.employee);
  });

  it("AC11: on the stacked rows a marked member has the badge in the badge slot, beside Not confirmed; an unmarked one has none", () => {
    const [rosa = [], linh = []] = stackedRows(render([ROSA, MARKED]));
    expect(linh[0]).toBe("Dang, Linh");
    expect([...linh.slice(1, 3)].sort()).toEqual([TEXT.employee, TEXT.notConfirmed].sort());
    expect(rosa).not.toContain(TEXT.employee);
  });

  it("AC11: the badge is a Badge of kind employee, once in the table and once on the stacked rows, for the marked member alone", () => {
    render([ROSA, MARKED]);
    expect(badges.filter((badge) => badge.kind === "employee").map((badge) => badge.children)).toEqual([TEXT.employee, TEXT.employee]);
  });
});

// Issue 375, AC2: the card draws PersonBadge after the name in the table and in the stacked row's badge slot, handing it the
// row's person and both words. Which badge a person gets is personBadge's (src/members.test.ts) and what each looks like is
// PersonBadge's (app/admin/person-badge.test.ts); here the card is read as the tree it returns, so what is checked is what it
// hands PersonBadge, and where.
describe("AC2 (issue 375) — the card draws PersonBadge", () => {
  const LENNY = member({ firstName: "Lenny", lastName: "Admin", email: "lenny@example.com", role: "admin" });

  /** What each PersonBadge under `node` is handed. */
  const personBadgesIn = (node: unknown) => findAll(node as never, PersonBadge).map((badge) => ({ person: badge.props.person, words: badge.props.words }));

  it("AC2: an admin's table name cell and stacked badge slot each draw one PersonBadge, handed the admin's row and both words", () => {
    const tree = NeverSubscribedList(props([LENNY]));
    const [table] = findAll(tree, DataTable);
    const [stacked] = findAll(tree, RowList);
    const wanted = [{ person: expect.objectContaining({ role: "admin", employee: false }), words: { admin: TEXT.admin, employee: TEXT.employee } }];
    const tableRows = (table?.props.rows ?? []) as { cells: unknown[] }[];
    const stackedRows = (stacked?.props.rows ?? []) as { badge: unknown }[];
    expect(tableRows.map((row) => personBadgesIn(row.cells[0]))).toEqual([wanted]);
    expect(stackedRows.map((row) => personBadgesIn(row.badge))).toEqual([wanted]);
  });
});

// Issue 375, AC5: the phone never wraps. That a nowrap column's cells don't is DataTable's (components/ui/data-table.test.ts);
// here the card's phone column sets it.
describe("AC5 (issue 375) — the phone column", () => {
  it("AC5: the table's phone column sets nowrap", () => {
    const [table] = findAll(NeverSubscribedList(props([ROSA])), DataTable);
    const columns = (table?.props.columns ?? []) as DataTableColumn[];
    expect(columns.find((column) => column.id === "phone")?.nowrap).toBe(true);
  });
});
