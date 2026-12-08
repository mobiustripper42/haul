// Issue 292, AC1–AC5: a season's Members page, `await MembersPage({ params })` for a prepaid product's id, with `next/headers`
// faked and the composition root mocked, as ./page.test.ts renders the Supper Club's. Read as the tree the page returns (what
// it hands `ShareHoldersList`) and as its markup. The translator is a stand-in that writes each key with its values, as
// app/admin/page.test.ts has it, so a line is read by which it is and what it carries, not by its words. Who holds a share is
// activeSubscribers' and the per-size counts sizeCounts' (src/member-list.test.ts); the list's own markup is
// ./share-holders-list.test.ts's; the header is faked. The Supper Club's page is ./page.test.ts's, unchanged (AC9).
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminMembersCsvPath } from "@core/admin-paths.js";
import type { MemberRow } from "@core/member-list.js";
import type { Role } from "@core/members.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { SEASON } from "../../../../account/share-fixture";
import { emptyRequest } from "../../../../next-headers-fake";
import { attributesOf, findAll, redirectOf, textsOf } from "../../../../screen-test-helpers";
import { cancelledShare, holdShare, pendingShare } from "../../../share-holders-fixture";
import { MembersList } from "./members-list";
import { NeverSubscribedList } from "./never-subscribed-list";
import MembersPage from "./page";
import { ShareHoldersList } from "./share-holders-list";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the Members page has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("../../../../language", () => ({
  getLanguage: async () => "en",
  getTranslator: async () => (key: string, values?: Record<string, string | number>) => line(key, values),
}));

/** The stand-in translator's line: the key, and the values when there are any. */
function line(key: string, values?: Record<string, string | number>): string {
  return values === undefined ? `«${key}»` : `«${key} ${JSON.stringify(values)}»`;
}

/** Each stand-in line in `html`'s text, in order: its key and its values, each value as a string. */
const linesIn = (html: string): { key: string; values?: Record<string, string> }[] =>
  [...textsOf(html).join(" ").matchAll(/«([\w.]+)(?: (\{[^»]*\}))?»/g)].map(([, key = "", json]) =>
    json === undefined
      ? { key }
      : { key, values: Object.fromEntries(Object.entries(JSON.parse(json) as Record<string, unknown>).map(([name, value]) => [name, String(value)])) },
  );

const DAY = 24 * 60 * 60_000;

const ROSA = { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett", phone: "(216) 555-0187" };
const CHIDI = { email: "chidi@example.com", firstName: "Chidi", lastName: "Abara", phone: "(216) 555-0142" };
const MARCO = { email: "marco@example.com", firstName: "Marco", lastName: "Castillo", phone: "(440) 555-0123" };
const WAIT = { email: "wait@example.com", firstName: "Wait", lastName: "Aaron" };

const pageFor = (productId: string) => MembersPage({ params: Promise.resolve({ product: productId }) });

/** The season's Members page as a tree; a 404 fails the test as an assertion, so it reads as the page refusing the season. */
const seasonPage = async (season: ProductWithOptions): Promise<ReactNode> => {
  try {
    return await pageFor(season.id);
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) expect.fail("the season's Members page answered 404");
    throw e;
  }
};

/** What the page hands the season's list: the people, by their current subscription's email, in no particular order. */
const listedEmails = (element: ReactNode): string[] =>
  ((findAll(element, ShareHoldersList)[0]?.props.rows ?? []) as MemberRow[]).map((person) => person.current.email).sort();

async function signInAs(role: Role): Promise<void> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
}

let season: ProductWithOptions;

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  season = services.repo.addProduct({ ...SEASON, cap: 40 });
});

describe("AC1 — a season's Members page", () => {
  it("AC1: under a season's id, a signed-in member whose role is not admin goes to /", async () => {
    await signInAs("member");
    await expect(redirectOf(pageFor(season.id))).resolves.toBe("/");
  });
});

describe("a season's Members page, signed in as an admin", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  describe("AC2 — one row per share holder", () => {
    it("AC2: the list gets each active holder once, for this season, and not a cancelled share or a pending signup", async () => {
      await holdShare(services.repo, season, ROSA);
      await holdShare(services.repo, season, CHIDI, { size: "Half share" });
      await cancelledShare(services.repo, season, MARCO);
      await pendingShare(services.repo, season, WAIT);

      const element = await seasonPage(season);

      expect(findAll(element, ShareHoldersList)).toHaveLength(1);
      expect(findAll(element, ShareHoldersList)[0]?.props.productId).toBe(season.id);
      expect(listedEmails(element)).toEqual(["chidi@example.com", "rosa@example.com"]);
    });
  });

  describe("AC3 — the count line", () => {
    it("AC3: it carries the held spots and the cap, then each size in position order with its count of listed holders, zeros included", async () => {
      await holdShare(services.repo, season, ROSA);
      await holdShare(services.repo, season, CHIDI);
      // Cancelled: neither held nor listed, so Half share counts none.
      await cancelledShare(services.repo, season, MARCO, { size: "Half share" });
      // Mid-payment: a held spot (countHeldSpots), not yet a listed holder.
      const midPayment = await pendingShare(services.repo, season, WAIT, { size: "Half share" });
      await services.repo.startSignupCharge(midPayment.subscriptionId, new Date());

      const lines = linesIn(renderToStaticMarkup(await seasonPage(season))).filter(
        ({ key }) => key === "admin.products.sold" || key === "admin.members.sizeCount",
      );

      expect(lines).toEqual([
        { key: "admin.products.sold", values: { n: "3", cap: "40" } },
        { key: "admin.members.sizeCount", values: { n: "2", size: "Full share" } },
        { key: "admin.members.sizeCount", values: { n: "0", size: "Half share" } },
      ]);
    });
  });

  describe("AC4 — the season's list, not the Supper Club's", () => {
    it("AC4: the page draws the season's list, and neither the Supper Club's list nor the never-subscribed list", async () => {
      await holdShare(services.repo, season, ROSA);
      await services.repo.createMember({ email: "never@example.com" });

      const element = await seasonPage(season);

      expect(findAll(element, ShareHoldersList)).toHaveLength(1);
      expect(findAll(element, MembersList)).toEqual([]);
      expect(findAll(element, NeverSubscribedList)).toEqual([]);
    });
  });

  describe("AC5 — no holders", () => {
    /** Every link's href in the page's markup. */
    const hrefsIn = (html: string): string[] => attributesOf(html, "a").map((a) => a.href ?? "");

    it("AC5: with no active holder, the season's empty card is drawn in place of the list, and the download stays", async () => {
      await cancelledShare(services.repo, season, MARCO);

      const element = await seasonPage(season);
      const html = renderToStaticMarkup(element);

      expect(findAll(element, ShareHoldersList)).toEqual([]);
      expect(linesIn(html).map(({ key }) => key)).toEqual(expect.arrayContaining(["admin.members.seasonEmptyTitle", "admin.members.seasonEmptyBody"]));
      expect(hrefsIn(html)).toContain(adminMembersCsvPath(season.id));
    });

    it("AC5: with a holder, the list is drawn and the empty card is not, and the download is there", async () => {
      await holdShare(services.repo, season, ROSA);

      const element = await seasonPage(season);
      const html = renderToStaticMarkup(element);

      expect(findAll(element, ShareHoldersList)).toHaveLength(1);
      expect(linesIn(html).map(({ key }) => key)).not.toContain("admin.members.seasonEmptyTitle");
      expect(hrefsIn(html)).toContain(adminMembersCsvPath(season.id));
    });
  });
});
