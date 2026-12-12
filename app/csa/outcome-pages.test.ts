// Issue 286, AC7, AC13 and AC14: /csa/done, and the already card a share holder sees in place on /csa (issue 267, AC10 and
// AC11, where /csa/already was), each `await Page()` rendered through react-dom/server with `next/headers` faked and the
// composition root handing out an InMemoryRepository, as app/supper-club/outcome-pages.test.ts holds the Supper Club's.
// These hold who reaches the done page and the values each page shows: the size, the amount, the dates, the weekday and
// (issue 287) the member's email address. The look at each width is the hand-back's (AC17).
//
// The screen's translator is faked, as in app/csa/page.test.ts, to write each line as its key and values, «key»{values}: no
// test here reads the catalog's words. A value inside a line is read on its own, and a line shown in some states and not in
// others by its key.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Member } from "@core/members.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate, monthDay, weekdayName } from "@core/pickup-week.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../next-headers-fake";
import { redirectOf, textsOf } from "../screen-test-helpers";
import { SUPPER_CLUB_FROM_PAY } from "../supper-club/paths";
import CsaDone from "./done/page";
import Csa from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));
/** Each line as its key and its values, the values' names sorted: «key»{"a":…,"b":…}. */
const screen = vi.hoisted(() => ({
  line: (key: string, values?: Record<string, string | number>): string =>
    values === undefined
      ? `«${key}»`
      : `«${key}»${JSON.stringify(Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b))))}`,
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
  getSessionSecret: () => services.secret,
  isProduction: () => process.env.NODE_ENV === "production",
  getFarmContactEmail: () => undefined,
}));
vi.mock("../language", () => ({
  getLanguage: async () => "en",
  getEmailLanguageDefault: async () => "en",
  getTranslator: async () => screen.line,
}));

const { line } = screen;

// 2026-12-03 in Cleveland: before the season's first pickup.
const TODAY = new Date("2026-12-03T17:00:00.000Z");
const ADA = "ada@example.com";

const WEEKLY: ProductInput = {
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [{ name: "Size", position: 1, options: [{ name: "2 person", priceCents: 5000, position: 1 }] }],
};

/** The season, picked up on Tuesdays: its first week is May 30's, picked up June 1; its last pickup is October 26. */
const SEASON: ProductInput = {
  name: "A season",
  cap: 300,
  billing: "prepaid",
  firstPickupDate: "2027-06-01",
  lastPickupDate: "2027-10-31",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  pickupFirstOffset: 2,
  pickupLastOffset: 2,
  optionTypes: [
    {
      name: "Share size",
      position: 1,
      options: [
        { name: "Full share", priceCents: 79500, position: 1 },
        { name: "Half share", priceCents: 39500, position: 2 },
      ],
    },
  ],
};
const FIRST_DAY = "2027-06-01";
const LAST_DAY = "2027-10-26";

let club: ProductWithOptions;
let season: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  club = services.repo.addProduct(WEEKLY);
  season = services.repo.addProduct(SEASON);
});

afterEach(() => {
  vi.useRealTimers();
});

/** A member with a first name, signed in by cookie. */
const signIn = async (): Promise<Member> => {
  const member = await services.repo.saveAccount({ email: ADA, firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
  await services.repo.confirmMemberEmail(member.id, TODAY);
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
  return member;
};

/** An active subscription to `on`, its first option of each type picked, its one row for `pickupDate`, paid `cents`. */
const subscribe = async (member: Member, on: ProductWithOptions, pickupDate: string, cents: number) => {
  const row = await services.repo.savePendingSignup({
    memberId: member.id,
    productId: on.id,
    choices: Object.fromEntries(on.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no option"])),
    firstChargeCents: cents,
    weeklyCents: cents,
    pickupDate,
    consentText: "I agree.",
    consentAt: TODAY,
  });
  await services.repo.confirmSignupRows(row.ledgerId, `PAYMENT_${on.name}`, row.amountCents, TODAY);
};

/** A Full share, paid at its price, for the season's first week. */
const buyShare = async (member: Member, cents = 79500) => subscribe(member, season, "2027-05-30", cents);

/** Every run of text the done page shows. */
const doneTexts = async () => textsOf(renderToStaticMarkup(await CsaDone()));
const shownWith = (texts: string[], value: string) => texts.filter((text) => text.includes(value));

describe("AC14 — who reaches /csa/done", () => {
  it("AC14: a signed-out visitor goes to /csa", async () => {
    expect(await redirectOf(CsaDone())).toBe("/csa");
  });

  it("AC14: a signed-in member with no share goes to /csa", async () => {
    await signIn();
    expect(await redirectOf(CsaDone())).toBe("/csa");
  });

  it("AC14: a member whose only subscription is the Supper Club's goes to /csa", async () => {
    await subscribe(await signIn(), club, "2027-01-03", 5000);
    expect(await redirectOf(CsaDone())).toBe("/csa");
  });
});

describe("AC14 — what /csa/done shows", () => {
  it("AC14: it shows the member's size, the amount paid and the first pickup date", async () => {
    await buyShare(await signIn());
    const texts = await doneTexts();
    expect(shownWith(texts, "Full share")).not.toEqual([]);
    expect(shownWith(texts, formatUsdWhole(79500))).not.toEqual([]);
    expect(shownWith(texts, formatPickupDate(FIRST_DAY, "en"))).not.toEqual([]);
  });

  it("AC14: the amount paid is what the confirmation holds, not the size's price today", async () => {
    await buyShare(await signIn(), 70000);
    const texts = await doneTexts();
    expect(shownWith(texts, formatUsdWhole(70000))).not.toEqual([]);
    expect(shownWith(texts, formatUsdWhole(79500))).toEqual([]);
  });
});

describe("AC13 — the share's own pickup day on /csa/done", () => {
  const day = weekdayName(FIRST_DAY, "en");

  it("AC13: the pickup line names the paid week's weekday, and the next steps that weekday with the season's first and last days", async () => {
    await buyShare(await signIn());
    const texts = await doneTexts();
    expect(shownWith(texts, line("csa.done.pickupWhere", { day }))).not.toEqual([]);
    expect(shownWith(texts, line("csa.done.next.pickup", { day, first: monthDay(FIRST_DAY, "en"), last: monthDay(LAST_DAY, "en") }))).not.toEqual([]);
  });

  it("AC13: opened after the first week's cutoff, it still names the week paid for, not the next one on sale", async () => {
    vi.setSystemTime(new Date("2027-06-10T16:00:00.000Z"));
    await buyShare(await signIn());
    const texts = await doneTexts();
    expect(shownWith(texts, formatPickupDate(FIRST_DAY, "en"))).not.toEqual([]);
    expect(shownWith(texts, formatPickupDate("2027-06-15", "en"))).toEqual([]);
  });

  it("AC13: no line is the Supper Club's pickup line", async () => {
    await buyShare(await signIn());
    expect(shownWith(await doneTexts(), "«supperClub.box.pickupWhere")).toEqual([]);
  });
});

// Issue 287, AC6: the thank-you line names the address the confirmation went to.
describe("AC6 (issue 287) — the thank-you line on /csa/done", () => {
  it("AC6: a member with a first name is thanked by name, with their email address", async () => {
    await buyShare(await signIn());
    expect(shownWith(await doneTexts(), line("csa.done.thanks", { firstName: "Ada", email: ADA }))).not.toEqual([]);
  });

  it("AC6: a member with no first name is thanked without one, with their email address", async () => {
    const member = await services.repo.createMember({ email: ADA });
    await services.repo.confirmMemberEmail(member.id, TODAY);
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
    await buyShare(member);
    expect(shownWith(await doneTexts(), line("csa.done.thanksNoName", { email: ADA }))).not.toEqual([]);
  });
});

describe("AC7 — the already card on /csa (issue 267, AC11)", () => {
  /** What /csa shows, drawn in place: a redirect fails the test on where it went. */
  const alreadyTexts = async (query: { from?: string }) => {
    try {
      return textsOf(renderToStaticMarkup(await Csa({ searchParams: Promise.resolve(query) })));
    } catch (e) {
      const to = (e as { redirectTo?: unknown } | null)?.redirectTo;
      if (typeof to === "string") expect.fail(`/csa redirected to ${to}`);
      throw e;
    }
  };

  it("AC7: with the Pay mark, the page says nothing was charged", async () => {
    await buyShare(await signIn());
    expect(shownWith(await alreadyTexts({ from: SUPPER_CLUB_FROM_PAY }), line("supperClub.already.nothing"))).not.toEqual([]);
  });

  it("AC7: without the mark, as a plain visit to /csa lands, it does not", async () => {
    await buyShare(await signIn());
    expect(shownWith(await alreadyTexts({}), line("supperClub.already.nothing"))).toEqual([]);
  });
});
