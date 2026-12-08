// Issue 292, AC1 and AC7: a share holder's page, `await AdminMember({ params, searchParams })` under a prepaid product's id, with
// `next/headers` faked and the composition root mocked, as ./page.test.ts renders the Supper Club's member page. Read as its
// markup. The translator is a stand-in that writes each key with its values, as app/admin/page.test.ts has it, so what is read
// is the values the page shows, not its words. Who holds a share is activeSubscribers' (src/member-list.test.ts); the amount
// paid and the first pickup day are findSignupConfirmation's (the lookup the member's own share card reads), so the page is
// checked against what it returns. The `paid` badge beside the name is checked at the hand-back. The Supper Club's member page
// is ./page.test.ts's, unchanged (AC9).
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminProductPath } from "@core/admin-paths.js";
import type { Role } from "@core/members.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPhone } from "@core/phone.js";
import { firstWeek, formatPickupDate, formatShortDate } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { SEASON } from "../../../../../account/share-fixture";
import { emptyRequest } from "../../../../../next-headers-fake";
import { attributesOf, redirectOf, textsOf } from "../../../../../screen-test-helpers";
import { cancelledShare, holdShare } from "../../../../share-holders-fixture";
import { addSupperClub, pendingSignup } from "../../../../subscribers-fixture";
import AdminMember from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../../../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../../../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../../../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../../../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the admin member page has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../../../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("../../../../../language", () => ({
  getLanguage: async () => "en",
  getTranslator: async () => (key: string, values?: Record<string, string | number>) =>
    values === undefined ? `«${key}»` : `«${key} ${JSON.stringify(values)}»`,
}));
// The Supper Club's confirm posts to this action; a season's page must have no form at all.
vi.mock("./actions", () => {
  const formAction = () => ({ name: "$ACTION_ID_cancelForMember", action: "cancelForMember" });
  const action = () => Object.assign(async () => {}, { $$FORM_ACTION: formAction });
  return { cancelForMember: Object.assign(action(), { bind: () => action() }) };
});

const DAY = 24 * 60 * 60_000;
const SHARI = { email: "shari@example.com", firstName: "Shari", lastName: "Holder", phone: "2165550144" };
/** Noon in Cleveland on Friday, November 20, 2026: bought November 20. */
const PAID_AT = new Date("2026-11-20T17:00:00.000Z");
/** Charged less than the Half share's price, so the amount shown is what was paid, not the size's price. */
const CHARGED = 30000;
/** The season's first week moved to Wednesday, June 2 only, so the first pickup shown is the confirmation's, not the product's June 1. */
const MOVED_FIRST_DAY = "2027-06-02";

let season: ProductWithOptions;

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  season = services.repo.addProduct(SEASON);
});

async function signInAs(role: Role): Promise<void> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
}

const pageOf = (subscription: string, query: { cancel?: string } = {}, productId: string = season.id) =>
  AdminMember({ params: Promise.resolve({ product: productId, subscription }), searchParams: Promise.resolve(query) });

/** True when the page was Next's not-found. */
const notFoundOf = async (pending: Promise<unknown>): Promise<boolean> => {
  try {
    await pending;
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) return true;
    throw e;
  }
  return false;
};

/** The holder's page as markup; a 404 fails the test as an assertion, so it reads as the page refusing the holder. */
const holderHtml = async (subscription: string, query: { cancel?: string } = {}): Promise<string> => {
  let element: ReactNode;
  try {
    element = await pageOf(subscription, query);
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) expect.fail("the holder's page answered 404");
    throw e;
  }
  return renderToStaticMarkup(element);
};

/** Each link's href on the page. */
const hrefsIn = (html: string): string[] => attributesOf(html, "a").map((a) => a.href ?? "");

describe("AC1 — a holder's page", () => {
  it("AC1: under a season's id, a signed-in member whose role is not admin goes to /", async () => {
    const { subscriptionId } = await holdShare(services.repo, season, SHARI);
    await signInAs("member");
    await expect(redirectOf(pageOf(subscriptionId))).resolves.toBe("/");
  });
});

describe("AC7 — a holder's page shows their share and has no cancel", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  /** Shari's Half share, charged CHARGED at PAID_AT, its first week moved; her subscription id and her confirmation. */
  const shari = async () => {
    await services.repo.savePickupWeek(season.id, { weekOf: firstWeek(season), closedAt: null, note: null, firstDay: MOVED_FIRST_DAY, lastDay: MOVED_FIRST_DAY });
    const { subscriptionId, memberId } = await holdShare(services.repo, season, SHARI, { size: "Half share", chargeCents: CHARGED, paidAt: PAID_AT });
    const confirmation = await services.repo.findSignupConfirmation(memberId, season.id);
    if (!confirmation) throw new Error("Shari's share was not confirmed");
    return { subscriptionId, confirmation };
  };

  it("AC7: it carries the holder's name, the season's name, the size, the bought date, the amount paid, the first pickup day, the email and the phone", async () => {
    const { subscriptionId, confirmation } = await shari();
    expect(confirmation.firstDay).toBe(MOVED_FIRST_DAY);

    const text = textsOf(await holderHtml(subscriptionId)).join(" ");

    for (const value of [
      "Holder, Shari",
      SEASON.name,
      "Half share",
      formatShortDate("2026-11-20", "en"),
      formatUsdWhole(confirmation.firstChargeCents),
      formatPickupDate(confirmation.firstDay, "en", "long"),
      SHARI.email,
      formatPhone(SHARI.phone),
    ]) {
      expect(text).toContain(value);
    }
  });

  it("AC7: All members goes back to the season's Members page", async () => {
    const { subscriptionId } = await shari();
    expect(hrefsIn(await holderHtml(subscriptionId))).toContain(adminProductPath(season.id, "members"));
  });

  it("AC7: there is no cancel control, and ?cancel=1 changes nothing", async () => {
    const { subscriptionId } = await shari();

    const opened = await holderHtml(subscriptionId);
    const asked = await holderHtml(subscriptionId, { cancel: "1" });

    expect(hrefsIn(opened)).toContain(adminProductPath(season.id, "members"));
    expect(attributesOf(opened, "form")).toEqual([]);
    expect(hrefsIn(opened).filter((href) => href.includes("cancel="))).toEqual([]);
    expect(asked).toBe(opened);
  });

  it("AC7: a cancelled share of the season answers 404", async () => {
    const subscriptionId = await cancelledShare(services.repo, season, SHARI);
    await expect(notFoundOf(pageOf(subscriptionId))).resolves.toBe(true);
  });

  it("AC7: another product's subscription, under the season's id, answers 404", async () => {
    const supperClub = addSupperClub(services.repo);
    const signup = await pendingSignup(services.repo, supperClub, { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett" }, ["2 people", "Vegan"]);
    await services.repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, PAID_AT);
    await expect(notFoundOf(pageOf(signup.subscriptionId))).resolves.toBe(true);
  });
});
