// Issue 59, AC3, AC5 and AC6: the members list, `MembersList` rendered through react-dom/server with the
// rows it is given and a stand-in for the words the page translates, so what is read is the list's own
// markup, not the page's. What the page gives it (which rows, in which words) is app/admin/page.test.ts's;
// searching and sorting as the admin types is e2e/admin-members.spec.ts. Issue 263: the list takes people, each a
// member's current subscription and their earlier ones; issue 59's cases read one-subscription people. Vitest runs with
// no DOM, so what is read here is the list as it loads; what a press does is e2e/admin-members.spec.ts.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRow } from "@core/member-list.js";
import type { Subscriber } from "@core/ports/repository.js";
import { fill } from "../../../../fill";
import { Badge } from "../../../../../components/ui/badge";
import type { DataTableColumn } from "../../../../../components/ui/data-table";
import { attributesOf, findAll, textsOf } from "../../../../screen-test-helpers";
import { PersonBadge } from "../../../person-badge";
import { MembersList, type MembersListText } from "./members-list";
import { adminMemberPath } from "@core/admin-paths.js";

// Issue 375: DataTable and RowList are the real ones wrapped in spies, so the markup is what they write and the spies record
// what the list hands them: the table's columns and each row's cells, and each stacked row's badge slot.
const tables = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const stackedLists = vi.hoisted(() => [] as Array<Record<string, unknown>>);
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
vi.mock("../../../../../components/ui/row-list", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../components/ui/row-list")>();
  const { createElement: create } = await import("react");
  return {
    ...actual,
    RowList: function SpiedRowList(props: Parameters<typeof actual.RowList>[0]) {
      stackedLists.push(props);
      return create(actual.RowList, props);
    },
  };
});

beforeEach(() => {
  tables.length = 0;
  stackedLists.length = 0;
});

const TEXT: MembersListText = {
  search: "Find a member",
  searchPlaceholder: "Type to find",
  noMatch: 'None for "{q}"',
  columns: { name: "Who", email: "Mail", phone: "Ring", meal: "Food", joined: "When", status: "State" },
  status: { active: "On", cancelled: "Off" },
  refundOwed: "Owed back",
  cardDeclined: "Card bounced",
  sortBy: "Order by",
  sortLabels: { name: "By who", joined: "By when", meal: "By food", status: "By state" },
  joinedLine: "{meal} since {date}",
  past: "Gone by",
  earlier: "{n} before",
  employee: "Staff",
  admin: "Boss",
  comp: "Free",
};

let made = 0;
const subscriber = (over: Partial<Subscriber> = {}): Subscriber => ({
  subscriptionId: `subscription-${++made}`,
  memberId: `member-${made}`,
  firstName: "Rosa",
  lastName: "Bennett",
  email: "rosa@example.com",
  phone: "(216) 555-0187",
  options: [
    { typeName: "How many people?", optionName: "2 people" },
    { typeName: "Which menu?", optionName: "Vegan" },
  ],
  joinedDate: "2026-12-01",
  status: "active",
  refundOwed: false,
  cardDeclined: false,
  employee: false,
  role: "member",
  comped: false,
  ...over,
});

const ROSA = subscriber();
const CHIDI = subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", phone: "(216) 555-0142", joinedDate: "2026-12-11" });
const MARCO = subscriber({ firstName: "Marco", lastName: "Castillo", email: "marco@example.com", phone: "(440) 555-0123" });

/** Issue 291: the product the list is for; its member pages are under it. */
const PRODUCT_ID = "5c000000-0000-4000-8000-000000000291";

const render = (rows: MemberRow[]) => renderToStaticMarkup(createElement(MembersList, { rows, text: TEXT, language: "en", productId: PRODUCT_ID }));

/** Each subscription as a person holding only it. */
const alone = (...rows: Subscriber[]): MemberRow[] => rows.map((row) => ({ memberId: row.memberId, current: row, earlier: [] }));

/** The cells of each table row, each as its text. */
const tableRows = (html: string): string[][] => {
  const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "";
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) =>
    [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(([, cell = ""]) => textsOf(cell).join(" ")),
  );
};

/** Each column header: its word, its aria-sort, and whether a button sorts it. */
const tableHeaders = (html: string) => {
  const head = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(html)?.[1] ?? "";
  return [...head.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)].map(([, attributes = "", cell = ""]) => ({
    word: textsOf(cell)[0],
    ariaSort: attributesOf(`<th${attributes}>`, "th")[0]?.["aria-sort"],
    sorts: attributesOf(cell, "button").length === 1,
  }));
};

describe("AC3 — the rows", () => {
  it('AC3: a row reads "Last, First", email, phone, the meal, the joined date and the Active badge', () => {
    expect(tableRows(render(alone(ROSA)))).toEqual([["Bennett, Rosa", "rosa@example.com", "(216) 555-0187", "2 people · Vegan", "Dec\u00a01", TEXT.status.active]]);
  });

  it("AC3: there is one row for each row it is given", () => {
    expect(tableRows(render(alone(ROSA, CHIDI, MARCO)))).toHaveLength(3);
  });

  it("AC3: a member with no name and no phone has empty cells, not the word null", () => {
    const ada = subscriber({ firstName: null, lastName: null, phone: null, email: "ada@example.com" });
    expect(tableRows(render(alone(ada)))).toEqual([["", "ada@example.com", "", "2 people · Vegan", "Dec\u00a01", TEXT.status.active]]);
  });

  it("AC3: the columns show the six column words it is given, in order: name, email, phone, meal, joined, status", () => {
    const { name, email, phone, meal, joined, status } = TEXT.columns;
    expect(tableHeaders(render(alone(ROSA))).map((header) => header.word)).toEqual([name, email, phone, meal, joined, status]);
  });
});

describe("AC5 — the list as it opens", () => {
  it("AC5: it opens sorted by name, ascending, whatever order the rows come in", () => {
    expect(tableRows(render(alone(MARCO, ROSA, CHIDI))).map((row) => row[0])).toEqual(["Abara, Chidi", "Bennett, Rosa", "Castillo, Marco"]);
  });

  it("AC5: the search field is empty and holds the placeholder, and the label's words are on the page", () => {
    const html = render(alone(ROSA));
    const [field, ...others] = attributesOf(html, "input").filter((input) => input.type === "search");
    expect(others).toEqual([]);
    expect(field?.placeholder).toBe(TEXT.searchPlaceholder);
    expect(field?.value ?? "").toBe("");
    expect(textsOf(html)).toContain(TEXT.search);
  });
});

describe("AC6 — the headers as the list opens", () => {
  it("AC6: Name carries aria-sort ascending, and Meal, Joined and Status carry none", () => {
    const headers = tableHeaders(render(alone(ROSA)));
    const ariaSort = (word: string) => headers.find((header) => header.word === word)?.ariaSort;
    expect([TEXT.columns.name, TEXT.columns.meal, TEXT.columns.joined, TEXT.columns.status].map(ariaSort)).toEqual(["ascending", "none", "none", "none"]);
  });

  it("AC6: Name, Meal, Joined and Status have a sort button, and Email and Phone do not", () => {
    const sorting = tableHeaders(render(alone(ROSA))).filter((header) => header.sorts);
    expect(sorting.map((header) => header.word)).toEqual([TEXT.columns.name, TEXT.columns.meal, TEXT.columns.joined, TEXT.columns.status]);
  });
});

// Issue 222: the display rule is formatPhone's (src/phone.test.ts); the table's phone cell and the stacked rows'
// email · phone note show the phone through it.
describe("AC5 (issue 222) — the phone, in the table and on the stacked rows", () => {
  /** Each stacked row's last line: its email · phone note. */
  const notesOf = (html: string): (string | undefined)[] =>
    [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => textsOf(inner).at(-1));

  it("AC5: a stored 2165551234 reads (216) 555-1234 in the phone cell and in the note", () => {
    const html = render(alone(subscriber({ phone: "2165551234" })));
    expect(tableRows(html).map((row) => row[2])).toEqual(["(216) 555-1234"]);
    expect(notesOf(html)).toEqual(["rosa@example.com · (216) 555-1234"]);
  });

  it("AC5: a stored 216-555-0187, saved before ten digits were kept, reads unchanged in the phone cell and in the note", () => {
    const html = render(alone(subscriber({ phone: "216-555-0187" })));
    expect(tableRows(html).map((row) => row[2])).toEqual(["216-555-0187"]);
    expect(notesOf(html)).toEqual(["rosa@example.com · 216-555-0187"]);
  });
});

// Issue 139: each row reads its own status, a cancelled row with a refund owed says so beside its badge, and each
// name links to the row's member page, in the table and on the stacked rows below 720px. Which rows are cancelled
// and owe a refund is listSubscribers' (src/adapters/signup-contract.ts); the words are the page's (app/admin/page.test.ts).
describe("AC4, AC9 (issue 139) — status, refund owed and the member page", () => {
  /** The stacked rows' items, each as its runs of text. */
  const stackedRows = (html: string): string[][] =>
    [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => textsOf(inner));

  /** Each link inside the table's body, then inside the stacked rows: where it goes and its text. */
  const linksIn = (html: string, part: "table" | "stacked"): { href: string; text: string }[] => {
    const scope =
      part === "table"
        ? (/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "")
        : [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => inner).join("");
    return [...scope.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => ({
      href: attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "",
      text: textsOf(inner).join(" "),
    }));
  };

  const CANCELLED = subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", status: "cancelled" });
  const OWED = subscriber({ firstName: "Marco", lastName: "Castillo", email: "marco@example.com", status: "cancelled", refundOwed: true });

  it("AC9: the status cell and the stacked row's badge read each row's own status: Active or Cancelled", () => {
    const html = render(alone(ROSA, CANCELLED));
    expect(tableRows(html).map((row) => row.at(-1))).toEqual([TEXT.status.cancelled, TEXT.status.active]);
    expect(stackedRows(html).map((row) => row.slice(0, 2))).toEqual([
      ["Abara, Chidi", TEXT.status.cancelled],
      ["Bennett, Rosa", TEXT.status.active],
    ]);
  });

  it("AC4: a cancelled row with a refund owed adds Refund owed beside its badge, in the status cell and in the stacked row; the others do not", () => {
    const html = render(alone(ROSA, CANCELLED, OWED));
    expect(tableRows(html).map((row) => row.at(-1))).toEqual([TEXT.status.cancelled, TEXT.status.active, `${TEXT.status.cancelled} ${TEXT.refundOwed}`]);
    expect(stackedRows(html).map((row) => row.slice(0, 3))).toEqual([
      ["Abara, Chidi", TEXT.status.cancelled, expect.not.stringMatching(TEXT.refundOwed)],
      ["Bennett, Rosa", TEXT.status.active, expect.not.stringMatching(TEXT.refundOwed)],
      ["Castillo, Marco", TEXT.status.cancelled, TEXT.refundOwed],
    ]);
  });

  // Issue 135: an active row holding a declined week says so beside its badge, as Refund owed does. Which rows hold one
  // is listSubscribers' (src/adapters/charge-run-contract.ts); the word is the page's (app/admin/page.test.ts).
  it("AC4 (issue 135): an active row with a card declined adds its word beside the badge, in the status cell and in the stacked row; the other does not", () => {
    const DECLINED = subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", cardDeclined: true });
    const html = render(alone(ROSA, DECLINED));
    expect(tableRows(html).map((row) => row.at(-1))).toEqual([`${TEXT.status.active} ${TEXT.cardDeclined}`, TEXT.status.active]);
    expect(stackedRows(html).map((row) => row.slice(0, 3))).toEqual([
      ["Abara, Chidi", TEXT.status.active, TEXT.cardDeclined],
      ["Bennett, Rosa", TEXT.status.active, expect.not.stringMatching(TEXT.cardDeclined)],
    ]);
  });

  it("AC9: each row's name links to its subscription's member page under the product, in the table and on the stacked rows", () => {
    const html = render(alone(ROSA, CANCELLED));
    const wanted = [
      { href: adminMemberPath(PRODUCT_ID, CANCELLED.subscriptionId), text: "Abara, Chidi" },
      { href: adminMemberPath(PRODUCT_ID, ROSA.subscriptionId), text: "Bennett, Rosa" },
    ];
    expect(linksIn(html, "table")).toEqual(wanted);
    expect(linksIn(html, "stacked")).toEqual(wanted);
  });
});

// Issue 263: a person is one row, drawn from their current subscription, with their earlier ones rolled up under it. Which
// subscription is current is groupByMember's (src/member-list.test.ts); here the list draws what it is given.
describe("issue 263 — a person's row and their earlier subscriptions, as the list loads", () => {
  /** The stacked rows' items, each as its runs of text. */
  const stackedItems = (html: string): string[] => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => inner);
  /** The table body's rows, each as its markup. */
  const bodyRows = (html: string): string[] => {
    const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "";
    return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row = ""]) => row);
  };
  /** Each link in `markup`: where it goes. */
  const hrefsIn = (markup: string): string[] => attributesOf(markup, "a").map((a) => a.href ?? "");
  /** The `aria-expanded` of each button in `markup` that carries one: a rolldown's toggle. */
  const togglesIn = (markup: string): string[] =>
    attributesOf(markup, "button")
      .map((button) => button["aria-expanded"])
      .filter((expanded): expanded is string => expanded !== undefined);

  // Rosa rejoined: her current subscription is active and her earlier one cancelled, owing a refund.
  const NOW = subscriber({
    memberId: "member-rosa",
    options: [
      { typeName: "How many people?", optionName: "3–4 people" },
      { typeName: "Which menu?", optionName: "Standard" },
    ],
    joinedDate: "2026-12-11",
    cardDeclined: true,
  });
  const THEN = subscriber({ memberId: "member-rosa", joinedDate: "2026-11-02", status: "cancelled", refundOwed: true });
  const BEFORE_THAT = subscriber({ memberId: "member-rosa", joinedDate: "2026-10-05", status: "cancelled" });
  const ROSA_REJOINED: MemberRow = { memberId: "member-rosa", current: NOW, earlier: [THEN, BEFORE_THAT] };
  const ABARA = alone(subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com" }));

  it("AC1: a person with earlier subscriptions is one row in the table and one in the stacked rows", () => {
    const html = render([ROSA_REJOINED, ...ABARA]);
    expect(bodyRows(html)).toHaveLength(2);
    expect(stackedItems(html)).toHaveLength(2);
  });

  it("AC2: the row's meal, joined date and status, with Card declined, are the current subscription's, and an earlier one's Refund owed is not raised to it", () => {
    const [cells] = tableRows(render([ROSA_REJOINED]));
    expect(cells?.slice(1)).toEqual(["rosa@example.com", "(216) 555-0187", "3–4 people · Standard", "Dec 11", `${TEXT.status.active} ${TEXT.cardDeclined}`]);
  });

  it("AC2: the stacked row's badge and joined line are the current subscription's, and an earlier one's Refund owed is not raised to it", () => {
    const [item = ""] = stackedItems(render([ROSA_REJOINED]));
    const texts = textsOf(item);
    expect(texts.slice(0, 3)).toEqual(["Bennett, Rosa", TEXT.status.active, TEXT.cardDeclined]);
    expect(texts).toContain(fill(TEXT.joinedLine, { meal: "3–4 people · Standard", date: "Dec 11" }));
    expect(texts).not.toContain(TEXT.refundOwed);
  });

  it("AC2: the name links to the current subscription's member page, in the table and on the stacked rows, and to no earlier one", () => {
    const html = render([ROSA_REJOINED]);
    expect(bodyRows(html).map(hrefsIn)).toEqual([[adminMemberPath(PRODUCT_ID, NOW.subscriptionId)]]);
    expect(stackedItems(html).map(hrefsIn)).toEqual([[adminMemberPath(PRODUCT_ID, NOW.subscriptionId)]]);
  });

  it("AC3: a person with earlier subscriptions has a toggle, closed on load, in their table row and their stacked row; a person with one subscription has none", () => {
    const html = render([ROSA_REJOINED, ...ABARA]);
    expect(bodyRows(html).map(togglesIn)).toEqual([[], ["false"]]);
    expect(stackedItems(html).map(togglesIn)).toEqual([[], ["false"]]);
  });

  it("AC4: Past is one button, not pressed as the list loads", () => {
    const html = render([ROSA_REJOINED, ...ABARA]);
    expect(attributesOf(html, "button").map((button) => button["aria-pressed"]).filter((pressed) => pressed !== undefined)).toEqual(["false"]);
  });
});

// Issue 315, AC11: an employee carries the Employee badge after their name in the table and beside the status in the
// stacked row. Who counts is isEmployee's (src/members.test.ts) and the badge is PersonBadge's (app/admin/person-badge.test.ts);
// here one person it accepts and one it refuses go through the list.
describe("AC11 (issue 315) — the Employee badge", () => {
  /** The stacked rows' items, each as its runs of text. */
  const stackedRows = (html: string): string[][] => [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner = ""]) => textsOf(inner));

  const MARKED = subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", employee: true });

  it("AC11: a marked member has the badge after the name in the table's name cell; an unmarked one has none anywhere in the row", () => {
    const [chidi = [], rosa = []] = tableRows(render(alone(ROSA, MARKED)));
    expect(chidi[0]).toBe(`Abara, Chidi ${TEXT.employee}`);
    expect(chidi.slice(1).join(" ")).not.toContain(TEXT.employee);
    expect(rosa.join(" ")).not.toContain(TEXT.employee);
  });

  it("AC11: on the stacked rows a marked member has the badge beside the status badge; an unmarked one has none", () => {
    const [chidi = [], rosa = []] = stackedRows(render(alone(ROSA, MARKED)));
    expect(chidi[0]).toBe("Abara, Chidi");
    expect([...chidi.slice(1, 3)].sort()).toEqual([TEXT.employee, TEXT.status.active].sort());
    expect(rosa).not.toContain(TEXT.employee);
  });
});

// Issue 375: what the list hands the table and the stacked rows, read from the spies: each person's table name cell and
// stacked badge slot, by their current subscription's id, as the trees the list builds. findAll does not render function
// components, so PersonBadge is found as the element the list draws, with what it is handed; a Comp badge is the Badge
// element the list draws.
describe("issue 375 — the person badge, the Comp badge and the phone column", () => {
  /** Each person's table name cell and stacked badge slot, by their current subscription's id, from the last render. */
  const slotsOf = (rows: MemberRow[]): Record<string, { nameCell: unknown; badgeSlot: unknown }> => {
    render(rows);
    const tableRows = (tables.at(-1)?.rows ?? []) as { id: string; cells: unknown[] }[];
    const stackedRows = (stackedLists.at(-1)?.rows ?? []) as { id: string; badge: unknown }[];
    return Object.fromEntries(
      tableRows.map((row) => [row.id, { nameCell: row.cells[0], badgeSlot: stackedRows.find((stacked) => stacked.id === row.id)?.badge }]),
    );
  };
  /** What each PersonBadge under `node` is handed. */
  const personBadgesIn = (node: unknown) => findAll(node as never, PersonBadge).map((badge) => ({ person: badge.props.person, words: badge.props.words }));
  /** What each Comp badge under `node` holds. */
  const compsIn = (node: unknown) => findAll(node as never, Badge).filter((badge) => badge.props.kind === "comp").map((badge) => badge.props.children);

  const LENNY = subscriber({ firstName: "Lenny", lastName: "Admin", email: "lenny@example.com", role: "admin" });
  const WORDS = { admin: TEXT.admin, employee: TEXT.employee };

  // Which badge a person gets is personBadge's (src/members.test.ts), what each looks like PersonBadge's
  // (app/admin/person-badge.test.ts); here the list hands PersonBadge the person's current row and both words.
  it("AC2: an admin's table name cell and stacked badge slot each draw one PersonBadge, handed their current row and both words", () => {
    const slots = slotsOf(alone(LENNY));
    const wanted = [{ person: expect.objectContaining({ role: "admin", employee: false }), words: WORDS }];
    expect(personBadgesIn(slots[LENNY.subscriptionId]?.nameCell)).toEqual(wanted);
    expect(personBadgesIn(slots[LENNY.subscriptionId]?.badgeSlot)).toEqual(wanted);
  });

  it("AC4: a person whose current subscription is comped has one Comp badge holding text.comp in the table's name cell and one in the stacked badge slot", () => {
    const COMPED = subscriber({ firstName: "Chidi", lastName: "Abara", email: "chidi@example.com", comped: true });
    const slots = slotsOf(alone(COMPED));
    expect(compsIn(slots[COMPED.subscriptionId]?.nameCell)).toEqual([TEXT.comp]);
    expect(compsIn(slots[COMPED.subscriptionId]?.badgeSlot)).toEqual([TEXT.comp]);
  });

  it("AC4: a person whose current subscription is not comped has no Comp badge in either", () => {
    const slots = slotsOf(alone(ROSA));
    expect(compsIn(slots[ROSA.subscriptionId]?.nameCell)).toEqual([]);
    expect(compsIn(slots[ROSA.subscriptionId]?.badgeSlot)).toEqual([]);
  });

  it("AC4: a person whose earlier subscription is comped and current one is not has no Comp badge on their row", () => {
    const now = subscriber({ memberId: "member-kit", firstName: "Kit", lastName: "Rejoined", email: "kit@example.com", joinedDate: "2026-12-11" });
    const then = subscriber({ memberId: "member-kit", firstName: "Kit", lastName: "Rejoined", email: "kit@example.com", joinedDate: "2026-11-02", status: "cancelled", comped: true });
    const slots = slotsOf([{ memberId: "member-kit", current: now, earlier: [then] }]);
    expect(compsIn(slots[now.subscriptionId]?.nameCell)).toEqual([]);
    expect(compsIn(slots[now.subscriptionId]?.badgeSlot)).toEqual([]);
  });

  it("AC4: an admin whose current subscription is comped draws both the PersonBadge and the Comp badge, in the name cell and in the badge slot", () => {
    const COMPED_ADMIN = subscriber({ firstName: "Lenny", lastName: "Admin", email: "lenny@example.com", role: "admin", comped: true });
    const slots = slotsOf(alone(COMPED_ADMIN));
    const { nameCell, badgeSlot } = slots[COMPED_ADMIN.subscriptionId] ?? {};
    const wanted = [{ person: expect.objectContaining({ role: "admin" }), words: WORDS }];
    expect({ person: personBadgesIn(nameCell), comp: compsIn(nameCell) }).toEqual({ person: wanted, comp: [TEXT.comp] });
    expect({ person: personBadgesIn(badgeSlot), comp: compsIn(badgeSlot) }).toEqual({ person: wanted, comp: [TEXT.comp] });
  });

  // That a nowrap column's cells don't wrap is DataTable's (components/ui/data-table.test.ts); here the phone column sets it.
  it("AC5: the table's phone column sets nowrap", () => {
    render(alone(ROSA));
    const columns = (tables.at(-1)?.columns ?? []) as DataTableColumn[];
    expect(columns.find((column) => column.id === "phone")?.nowrap).toBe(true);
  });
});
