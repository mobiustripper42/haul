// Issue 291, AC1–AC4: the admin's first page, the product list, `await AdminProducts()` with `next/headers` faked and the
// composition root mocked, as the admin pages' tests render theirs. Which products are current, their order, Past and each
// badge are productList's (src/products.test.ts), the kind line's choice and values productKindLine's
// (app/admin/product-row.test.ts); here, one case of each through the page, read as the tree it returns with every
// component called through but the links, the badge and the Disclosure, which are read as themselves. The translator is a
// stand-in that writes each key with its values, so a line is read by which it is and what it carries, not by its words.
// The header is faked; what it draws for the list is app/site-header.test.ts's.
import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Disclosure } from "../../components/ui/disclosure";
import { LinkLabel } from "../../components/ui/link-label";
import { TextLink } from "../../components/ui/text-link";
import { buyShare, SEASON } from "../account/share-fixture";
import { emptyRequest } from "../next-headers-fake";
import { findAll, textsOf } from "../screen-test-helpers";
import { SiteHeader } from "../site-header";
import AdminProducts from "./page";
import { activeSubscriber, addSupperClub } from "./subscribers-fixture";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({
  redirect: (await import("../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("/admin has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("../language", () => ({
  getLanguage: async () => "en",
  getTranslator: async () => (key: string, values?: Record<string, string | number>) => line(key, values),
}));

/** The stand-in translator's line: the key, and the values when there are any. */
function line(key: string, values?: Record<string, string | number>): string {
  return values === undefined ? `«${key}»` : `«${key} ${JSON.stringify(values)}»`;
}

// Tuesday, December 8, 2026, noon in Cleveland.
const NOW = new Date("2026-12-08T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const members = (product: ProductWithOptions) => `/admin/products/${product.id}/members`;

/** Components read as themselves; every other function component is called through, awaited when it is async. */
const KEPT = new Set<unknown>([Button, TextLink, Badge, Disclosure, LinkLabel]);

const expand = async (node: ReactNode): Promise<ReactNode> => {
  if (Array.isArray(node)) return Promise.all(node.map(expand));
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (typeof node.type === "function" && !KEPT.has(node.type)) return expand(await (node.type as (props: unknown) => ReactNode | Promise<ReactNode>)(node.props));
  if (node.props.children === undefined) return node;
  const children = await expand(node.props.children as ReactNode);
  return cloneElement(node, undefined, ...(Array.isArray(children) ? children : [children]));
};

type Row = { links: string[]; badges: string[]; text: string };
const rowOf = (li: ReactElement<Record<string, unknown>>): Row => ({
  links: [...findAll(li, TextLink), ...findAll(li, Button)].map((link) => String(link.props.href)).filter((href) => href !== "undefined"),
  badges: findAll(li, Badge).map((badge) => String(badge.props.kind)),
  text: textsOf(renderToStaticMarkup(li)).join(" "),
});

/** The page as a tree: every row, the current ones (outside the Disclosure) and the past ones (inside it). */
const page = async () => {
  const tree = await expand(await AdminProducts());
  const disclosures = findAll(tree, Disclosure);
  const pastItems = disclosures.flatMap((disclosure) => findAll(disclosure, "li"));
  const items = findAll(tree, "li");
  return {
    tree,
    disclosures,
    current: items.filter((item) => !pastItems.includes(item)).map(rowOf),
    past: pastItems.map(rowOf),
  };
};

let supperClub: ProductWithOptions;
let summer: ProductWithOptions;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  vi.mocked(SiteHeader).mockClear();
  const admin = await services.repo.createMember({ email: "lenny@example.com", role: "admin" });
  request.current.cookies.ocf_session = signSession({ subjectId: admin.id, expiresAt: new Date(NOW.getTime() + DAY).toISOString() }, services.secret);
  // The Supper Club: weekly, on sale, two of fifty spots held.
  supperClub = addSupperClub(services.repo);
  await activeSubscriber(services.repo, supperClub, { email: "rosa@example.com" }, ["2 people", "Vegan"]);
  await activeSubscriber(services.repo, supperClub, { email: "chidi@example.com" }, ["2 people", "Standard"]);
  // Summer 2027: a season whose sales open in January, one share of three hundred sold.
  summer = services.repo.addProduct({ ...SEASON, name: "Summer 2027", salesOpen: new Date("2027-01-15T14:00:00.000Z") });
  await buyShare(services.repo, await services.repo.createMember({ email: "marco@example.com" }), summer);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Ended seasons: Fall CSA 2026, over December 1, and Spring 2026, over June 30. */
const addEnded = () => {
  const fall = services.repo.addProduct({ ...SEASON, name: "Fall CSA 2026", cap: 150, firstPickupDate: "2026-11-03", lastPickupDate: "2026-12-01" });
  const spring = services.repo.addProduct({ ...SEASON, name: "Spring 2026", firstPickupDate: "2026-04-07", lastPickupDate: "2026-06-30" });
  return { fall, spring };
};

describe("AC1 — the products that have not ended", () => {
  it("AC1: one row per current product, in order, each row's name and Open going to /admin/products/<id>/members", async () => {
    addEnded();
    const { current } = await page();
    expect(current.map((row) => row.links)).toEqual([
      [members(supperClub), members(supperClub)],
      [members(summer), members(summer)],
    ]);
  });

  it("AC1: each current row names its product", async () => {
    const { current } = await page();
    expect(current.map((row) => [row.text.includes(supperClub.name), row.text.includes(summer.name)])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("AC1: a row under Past links the same way: its name and Open go to its Members", async () => {
    const { fall, spring } = addEnded();
    const { past } = await page();
    expect(past.map((row) => row.links)).toEqual([
      [members(fall), members(fall)],
      [members(spring), members(spring)],
    ]);
  });
});

describe("AC2 — ended products are folded under Past", () => {
  it("AC2: the ended products are inside one Disclosure, drawn closed, and no current product is", async () => {
    const { fall } = addEnded();
    const { disclosures, past } = await page();
    expect(disclosures.map((disclosure) => disclosure.props.open === true)).toEqual([false]);
    expect(past.map((row) => row.text.includes(fall.name))).toEqual([true, false]);
    expect(past.some((row) => row.text.includes(supperClub.name) || row.text.includes(summer.name))).toBe(false);
  });

  it("AC2: with no ended product the page has no Disclosure", async () => {
    const { disclosures, current } = await page();
    expect(current).toHaveLength(2);
    expect(disclosures).toEqual([]);
  });
});

describe("AC3 — each row's badge", () => {
  it("AC3: a product on sale has a Badge of kind onSale, an ended one of kind ended, and one not yet on sale none", async () => {
    addEnded();
    const { current, past } = await page();
    expect(current.map((row) => row.badges)).toEqual([["onSale"], []]);
    expect(past.map((row) => row.badges)).toEqual([["ended"], ["ended"]]);
  });
});

describe("AC4 — each row's kind, pickup and count", () => {
  it("AC4: a weekly product's count line is admin.members.taken with its held spots and its cap", async () => {
    const { current } = await page();
    expect(current[0]?.text ?? "").toContain(line("admin.members.taken", { n: 2, cap: 50 }));
  });

  it("AC4: a prepaid product's count line is admin.products.sold with its held spots and its cap", async () => {
    const { current } = await page();
    expect(current[1]?.text ?? "").toContain(line("admin.products.sold", { n: 1, cap: 300 }));
    expect(current[1]?.text ?? "").not.toContain("admin.members.taken");
  });

  it("AC4: a weekly row carries its pickup weekdays, and a season's row its weekday and first and last pickup days", async () => {
    const { current } = await page();
    // The Supper Club: Sunday and Monday. Summer 2027: Tuesdays, June 1 to October 26, 2027.
    expect([current[0]?.text.includes("Sunday"), current[0]?.text.includes("Monday")]).toEqual([true, true]);
    expect([current[1]?.text.includes("Tuesday"), current[1]?.text.includes("June"), current[1]?.text.includes("October"), current[1]?.text.includes("2027")]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
