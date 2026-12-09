// Issue 155: History, which issue 243 made the second list of /account/weeks: `await UpcomingWeeks()` with `next/headers`
// faked and the composition root mocked, as ./page.test.ts renders it, read in its History column. Who is let in and the
// header are ./page.test.ts's; which weeks are past is pastWeeks' and each row's marker, amount and line historyRows' (src/pickup-week.test.ts,
// src/account-weeks.test.ts). Here one case of each goes through the page, read by its row whole: the title, the meal
// and the amount as values, and the status line and badge, which the page picks by the row's line and marker, by
// their catalog lines (issue 211).
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { createTranslator, type MessageKey } from "@core/i18n.js";
import type { Member } from "@core/members.js";
import { mealLabel } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { cutoffInstant, firstWeek, monthDay, pickupWeek, weekTitle } from "@core/pickup-week.js";
import type { PendingSignup, SignupConfirmation } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { Badge, type BadgeKind } from "../../../components/ui/badge";
import { Hint } from "../../../components/ui/hint";
import { addSupperClub } from "../../admin/subscribers-fixture";
import { emptyRequest } from "../../next-headers-fake";
import { attributesOf, screenMarkup, textsOf } from "../../screen-test-helpers";
import { SUBSCRIPTION_BADGES } from "../../subscription-badges";
import { payDeclinedWeek } from "../declined-fixture";
import { productLine } from "../product-line";
import { SEASON } from "../share-fixture";
import { MARKER_BADGES } from "../week-markers";
import { historyColumn, listItems } from "./columns-fixture";
import UpcomingWeeks from "./page";
import { loadLastPickup } from "./rows";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("/account/weeks has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../site-header", () => ({ SiteHeader: async () => createElement("header", null, "the header") }));
// The Upcoming rows' forms, which are ./page.test.ts's: each action stands in for a server reference.
vi.mock("./actions", () => ({ skipWeek: async () => {}, unskipWeek: async () => {} }));

// Wednesday, February 3, 2027, noon in Cleveland: January 31's pickup ended Monday, February 1; February 7's is to come.
const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const JAN_3 = "2027-01-03";

const t = createTranslator("en");

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.useRealTimers();
});

const signIn = (member: Member): void => {
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
};

const ada = (): Promise<Member> =>
  services.repo.saveAccount({ email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "(216) 555-0134", language: "en" });

/** Ada's signup rows for `firstWeek`, picking 2 people, Standard, at $45 a week. */
const signup = (member: Member, firstWeek: string): Promise<PendingSignup> =>
  services.repo.savePendingSignup({
    memberId: member.id,
    productId: product.id,
    choices: Object.fromEntries(
      product.optionTypes.map((type) => [type.id, type.options.find((option) => ["2 people", "Standard"].includes(option.name))?.id ?? "no such option"]),
    ),
    firstChargeCents: 4500,
    weeklyCents: 4500,
    pickupDate: firstWeek,
    consentText: "I agree to a weekly charge of $45.",
    consentAt: new Date("2026-12-01T17:00:00.000Z"),
  });

/** Ada, signed in, with an active subscription whose first week is `firstWeek`; its id. */
const subscribedAda = async (firstWeek = JAN_3): Promise<string> => {
  const member = await ada();
  const rows = await signup(member, firstWeek);
  await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
  signIn(member);
  return rows.subscriptionId;
};

const close = (weekOf: string) => services.repo.closePickupWeek(product.id, weekOf, null, new Date("2027-01-12T15:00:00.000Z"));

const titleOf = (weekOf: string): string => weekTitle(t, pickupWeek(product, weekOf, null), "en");

const MEAL = "2 people · Standard";

/** The History column's markup, and each of its rows' runs of text, in order. */
const render = async (): Promise<{ html: string; rows: string[][] }> => {
  const html = historyColumn(renderToStaticMarkup(await UpcomingWeeks()));
  return { html, rows: listItems(html).map(textsOf) };
};

const rowTitled = (rows: string[][], title: string): string[] | undefined => rows.find((row) => row[0] === title);

// One member's past weeks: January 3 paid at signup ($45); January 10 paid by the charge run ($50); January 17
// closed with no charge; January 24 paid ($45) and then closed; January 31 neither, so not listed.
describe("AC7 (issue 155) — what each row holds", () => {
  const arrange = async (): Promise<string[][]> => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 5000);
    await close("2027-01-17");
    await services.repo.addLedgerRow(subscriptionId, "2027-01-24", "paid", 4500);
    await close("2027-01-24");
    return (await render()).rows;
  };

  it("AC7: the first week: the meal and the amount charged at signup", async () => {
    expect(rowTitled(await arrange(), titleOf(JAN_3))).toEqual([titleOf(JAN_3), MEAL, t("account.marker.paid"), formatUsdWhole(4500), t("account.history.signup")]);
  });

  it("AC7: a later paid week: the meal and the ledger's amount", async () => {
    expect(rowTitled(await arrange(), titleOf("2027-01-10"))).toEqual([titleOf("2027-01-10"), MEAL, t("account.marker.paid"), formatUsdWhole(5000), t("account.marker.paid")]);
  });

  it("AC7: a closed week with no charge: $0, with no meal line", async () => {
    expect(rowTitled(await arrange(), titleOf("2027-01-17"))).toEqual([titleOf("2027-01-17"), t("account.marker.closed"), t("account.marker.noMeal"), formatUsdWhole(0)]);
  });

  it("AC7: a week closed after it was paid: the meal and the amount", async () => {
    expect(rowTitled(await arrange(), titleOf("2027-01-24"))).toEqual([titleOf("2027-01-24"), MEAL, t("account.marker.noMeal"), formatUsdWhole(4500), t("account.history.closedPaid")]);
  });
});

// Issue 214, folded into issue 230: a past week paid by a week credit. January 10 paid, then closed after its cutoff,
// grants a week credit; January 17's enrolment spends it on a 0-cent paid row. Its line and badge by their catalog lines.
describe("issue 230 — a past week paid by a week credit", () => {
  it("issue 230: a week a week credit paid: the week credit badge, $0, then the week credit line", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 4500);
    await close("2027-01-10");
    await services.repo.enrolWeek(product.id, "2027-01-17", cutoffInstant(product, "2027-01-17"), 0);
    const row = rowTitled((await render()).rows, titleOf("2027-01-17"));
    expect(row?.slice(-3)).toEqual([t("account.marker.weekCredit"), formatUsdWhole(0), t("account.weeks.weekCredit")]);
  });
});

// Issue 137: a past week the member skipped. Its marker, amount and line are historyRows' (src/account-weeks.test.ts),
// a week both closed and skipped among them; here the row goes through the page once.
describe("AC7 (issue 137) — a past skipped week", () => {
  it("AC7: a skipped week: $0, with no meal line", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.skipWeek(subscriptionId, "2027-01-17");
    expect(rowTitled((await render()).rows, titleOf("2027-01-17"))).toEqual([titleOf("2027-01-17"), t("account.weeks.skipped"), t("account.marker.skipped"), formatUsdWhole(0)]);
  });
});

// Issue 138: which set a paid week reads is the repository contract's (src/adapters/week-credit-contract.ts); here
// the page shows each paid week's own set once, after a switch.
describe("AC4 (issue 138) — a paid week's picks, after a switch", () => {
  it("AC4: each paid week shows the picks it was charged for: the week a switch starts from its new meal, the week before it the signup's", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 8000);
    const vegan = Object.fromEntries(
      product.optionTypes.map((type) => [type.id, type.options.find((option) => ["3–4 people", "Vegan"].includes(option.name))?.id ?? "no such option"]),
    );
    await services.repo.switchPicks(subscriptionId, vegan, "2027-01-10", 8000);
    const { rows } = await render();
    expect(rowTitled(rows, titleOf(JAN_3))?.[1]).toBe(MEAL);
    expect(rowTitled(rows, titleOf("2027-01-10"))?.[1]).toBe("3–4 people · Vegan");
  });
});

// Issue 139: a cancel touches no ledger row, so History is unchanged after it; here one case goes through the page.
describe("AC2, AC5 (issue 139) — History after a cancel", () => {
  it("AC2: a cancelled member's History still lists each week charged before the cancel, with its amount", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-24", "paid", 4500);
    expect(await services.repo.cancelSubscription(subscriptionId, NOW)).toBe(true);
    const { rows } = await render();
    expect(rows.map((row) => row[0])).toEqual([titleOf("2027-01-24"), titleOf(JAN_3)]);
    for (const row of rows) expect(row).toContain(formatUsdWhole(4500));
  });
});

// Issue 198: a locked subscription's past weeks. Each row's marker, amount and line, a closed week's among them, are
// historyRows' (src/account-weeks.test.ts); here one Locked and one Card declined row go through the page, read whole as
// above, with the badge's kind by what Badge draws for it.
describe("issue 198 — History of a locked subscription", () => {
  const JAN_17 = "2027-01-17";
  const JAN_24 = "2027-01-24";
  const JAN_31 = "2027-01-31";

  /** Ada, signed in, subscribed from January 3, with a declined row for `declinedOn`; her ids. */
  const declinedAda = async (declinedOn: string): Promise<{ memberId: string; subscriptionId: string }> => {
    const member = await ada();
    const rows = await signup(member, JAN_3);
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    await services.repo.addLedgerRow(rows.subscriptionId, declinedOn, "declined", 4500);
    signIn(member);
    return { memberId: member.id, subscriptionId: rows.subscriptionId };
  };

  /** What Badge draws for `kind` with the catalog line `key`. */
  const badgeOf = (kind: BadgeKind, key: MessageKey): string => renderToStaticMarkup(createElement(Badge, { kind, children: t(key) }));

  /** The markup of the row titled `title`. */
  const rowMarkup = (html: string, title: string): string =>
    [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? "").find((inner) => textsOf(inner)[0] === title) ?? "";

  it("AC10: after the card update, a past week holding a locked row is Locked: the locked line, $0, the Locked badge of the locked kind, in date order among the others", async () => {
    // January 17 declined; the runs at the next two cutoffs locked January 24 and 31; then a card update paid January 17.
    const { memberId, subscriptionId } = await declinedAda(JAN_17);
    await services.repo.addLedgerRow(subscriptionId, JAN_24, "locked", 0);
    await services.repo.addLedgerRow(subscriptionId, JAN_31, "locked", 0);
    await payDeclinedWeek(services.repo, memberId, subscriptionId, NOW);
    const { html, rows } = await render();
    expect(rows.map((row) => row[0])).toEqual([titleOf(JAN_31), titleOf(JAN_24), titleOf(JAN_17), titleOf(JAN_3)]);
    expect(rowTitled(rows, titleOf(JAN_24))).toEqual([titleOf(JAN_24), t("account.history.locked"), t("account.marker.locked"), formatUsdWhole(0)]);
    expect(rowMarkup(html, titleOf(JAN_24))).toContain(badgeOf("locked", "account.marker.locked"));
  });

  it("AC12: a past declined week, unpaid, is Card declined, as account home's badge: the declined line and $0, with no meal line", async () => {
    await declinedAda(JAN_31);
    const { html, rows } = await render();
    expect(rowTitled(rows, titleOf(JAN_31))).toEqual([titleOf(JAN_31), t("account.history.declined"), t(SUBSCRIPTION_BADGES.declined.key), formatUsdWhole(0)]);
    expect(rowMarkup(html, titleOf(JAN_31))).toContain(badgeOf(SUBSCRIPTION_BADGES.declined.kind, SUBSCRIPTION_BADGES.declined.key));
  });

  it("AC13: once a card update pays the declined week, it is Paid, with its meal and amount, as any paid week; guards AC12", async () => {
    const { memberId, subscriptionId } = await declinedAda(JAN_31);
    await payDeclinedWeek(services.repo, memberId, subscriptionId, NOW);
    expect(rowTitled((await render()).rows, titleOf(JAN_31))).toEqual([titleOf(JAN_31), MEAL, t("account.marker.paid"), formatUsdWhole(4500), t("account.marker.paid")]);
  });
});

// Issue 283, AC8: the Supper Club picked up on Tuesday only, from Tuesday, January 5. Its first week is the week of
// Sunday, January 3, before its first pickup date.
describe("AC8 (issue 283) — History reads a product's weeks from its first week", () => {
  beforeEach(() => {
    services.repo = new InMemoryRepository();
    product = addSupperClub(services.repo, { firstPickupDate: "2027-01-05", pickupFirstOffset: 2, pickupLastOffset: 2 });
  });

  it("AC8: the first week, closed after it was paid, reads closed: the meal and the amount", async () => {
    await subscribedAda();
    await close(JAN_3);
    expect(rowTitled((await render()).rows, titleOf(JAN_3))).toEqual([titleOf(JAN_3), MEAL, t("account.marker.noMeal"), formatUsdWhole(4500), t("account.history.closedPaid")]);
  });

  it("AC8: loadLastPickup reads History's weeks by their Sundays: the last pickup is the paid week of January 10, passed", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 4500);
    expect(await loadLastPickup(product, subscriptionId, NOW)).toEqual({ week: expect.objectContaining({ weekOf: "2027-01-10" }), passed: true });
  });
});

// ---------------------------------------------------------------------------------------------
// Issue 290, AC4: a member holding both products, a Supper Club subscription and a paid share in the current season. Who
// holds both is holdsBoth's (../subscriber.test.ts); the rejected case, a Supper Club member with no share, is the tests
// above, which read each row whole. The share's row is shareHistoryRow's, as 3.8 built it (./page.test.ts, AC4 of issue
// 289); here where it sits, by the day it was paid, which each test picks by confirming the share then. The product line is
// productLine's (../product-line.test.ts), so a row's first line is read against what it draws, and the product's name and
// the meal as values.
describe("AC4 (issue 290) — History for a member holding both", () => {
  const JAN_10 = "2027-01-10";
  const JAN_17 = "2027-01-17";
  const JAN_24 = "2027-01-24";

  let season: ProductWithOptions;

  beforeEach(() => {
    season = services.repo.addProduct(SEASON);
  });

  /** The member's Full share of the season, for its first week, its payment confirmed at `paidAt`; its confirmation. */
  const buyShareAt = async (member: Member, paidAt: Date): Promise<SignupConfirmation> => {
    const option = season.optionTypes[0]?.options.find((candidate) => candidate.name === "Full share");
    const rows = await services.repo.savePendingSignup({
      memberId: member.id,
      productId: season.id,
      choices: Object.fromEntries(season.optionTypes.map((type) => [type.id, option?.id ?? "no such option"])),
      firstChargeCents: option?.priceCents ?? 0,
      weeklyCents: option?.priceCents ?? 0,
      pickupDate: firstWeek(season),
      consentText: "I agree to one charge for the season.",
      consentAt: new Date(paidAt.getTime() - 60_000),
    });
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, paidAt);
    const confirmation = await services.repo.findSignupConfirmation(member.id, season.id);
    if (!confirmation) throw new Error("the share was not confirmed");
    return confirmation;
  };

  /**
   * Ada, signed in, subscribed from January 3 (2 people, Standard, paid at signup) with January 10 paid ($50), January 17
   * closed with no charge and January 24 paid ($45), and holding a Full share paid at `paidAt`; the share's confirmation.
   */
  const bothAda = async (paidAt: Date): Promise<SignupConfirmation> => {
    const member = await ada();
    const rows = await signup(member, JAN_3);
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    await services.repo.addLedgerRow(rows.subscriptionId, JAN_10, "paid", 5000);
    await close(JAN_17);
    await services.repo.addLedgerRow(rows.subscriptionId, JAN_24, "paid", 4500);
    const share = await buyShareAt(member, paidAt);
    signIn(member);
    return share;
  };

  /** Noon in Cleveland on `day`. */
  const noonOn = (day: string): Date => new Date(`${day}T17:00:00.000Z`);

  it.each<[string, string, string[]]>([
    ["after every listed week", "2027-02-01", ["share", JAN_24, JAN_17, JAN_10, JAN_3]],
    ["between two weeks, the day after one", "2027-01-18", [JAN_24, "share", JAN_17, JAN_10, JAN_3]],
    ["on a week's own Sunday, below that week", JAN_17, [JAN_24, JAN_17, "share", JAN_10, JAN_3]],
    ["before every listed week", "2026-11-20", [JAN_24, JAN_17, JAN_10, JAN_3, "share"]],
  ])("AC4: a share paid %s: one list, newest first, the share's row placed by the day it was paid", async (_when, paidDay, order) => {
    const share = await bothAda(noonOn(paidDay));
    expect(share.chargedDate).toBe(paidDay);
    const { rows } = await render();
    expect(rows.map((row) => row[0])).toEqual(order.map((weekOf) => (weekOf === "share" ? season.name : titleOf(weekOf))));
    expect(rowTitled(rows, season.name)).toEqual([
      season.name,
      mealLabel(share.options),
      t(MARKER_BADGES.paid.key),
      formatUsdWhole(share.firstChargeCents),
      t("account.history.sharePaid", { date: monthDay(share.chargedDate, "en") }),
    ]);
  });

  it("AC4: one card and one list hold the Supper Club rows and the share's", async () => {
    await bothAda(noonOn("2027-01-18"));
    const { html, rows } = await render();
    expect(attributesOf(html, "section")).toHaveLength(1);
    expect(attributesOf(html, "ul")).toHaveLength(1);
    expect(rows).toHaveLength(5);
  });

  /** The markup inside each Hint in `markup`, in order, as screenMarkup reads it: each span carrying the class a Hint draws, read to its own closing tag. */
  const hintMarkups = (markup: string): string[] => {
    const hintClass = attributesOf(renderToStaticMarkup(createElement(Hint, { children: "x" })), "span")[0]?.class;
    expect(hintClass).toBeDefined();
    const tags = [...markup.matchAll(/<(\/?)span\b([^>]*)>/g)];
    return tags.flatMap((tag, at) => {
      if (tag[1] !== "" || attributesOf(`<span${tag[2] ?? ""}>`, "span")[0]?.class !== hintClass) return [];
      let depth = 0;
      for (const next of tags.slice(at)) {
        depth += next[1] === "" ? 1 : -1;
        if (depth === 0) return [screenMarkup(markup.slice(tag.index + tag[0].length, next.index))];
      }
      return [];
    });
  };

  /** The text of a Hint's markup, every run of white space one space. */
  const textOf = (markup: string): string => textsOf(markup).join(" ").replace(/\s+/g, " ");

  it.each<[string, string, string | undefined, MessageKey]>([
    ["the first week, paid at signup", JAN_3, MEAL, "account.history.signup"],
    ["a week paid by the charge run", JAN_10, MEAL, "account.marker.paid"],
    ["a week closed with no charge", JAN_17, undefined, "account.marker.closed"],
    ["a later paid week", JAN_24, MEAL, "account.marker.paid"],
  ])("AC4: %s: its first line is the product line, with the meal only on a paid week, then its status line", async (_what, weekOf, meal, line) => {
    await bothAda(noonOn("2027-01-18"));
    const { html } = await render();
    const row = listItems(html).find((item) => textsOf(item)[0] === titleOf(weekOf));
    expect(row, "no such row").toBeDefined();
    const hints = hintMarkups(row ?? "");
    expect(hints[0]).toBe(screenMarkup(renderToStaticMarkup(createElement(Fragment, null, productLine(t, product.name, meal)))));
    expect(textOf(hints[0] ?? "")).toContain(product.name);
    if (meal === undefined) expect(textOf(hints[0] ?? "")).not.toContain(MEAL);
    else expect(textOf(hints[0] ?? "")).toContain(meal);
    expect(hints.slice(1).map(textOf)).toEqual([t(line).replace(/\s+/g, " ")]);
  });
});
