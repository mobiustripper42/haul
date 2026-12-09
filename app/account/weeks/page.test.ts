// Issue 155: Upcoming weeks, `await UpcomingWeeks()` with `next/headers` faked and the composition root mocked, as
// app/account/page.test.ts renders /account. Who is let in is requireAccount's (app/account/subscriber.test.ts);
// which weeks are listed is upcomingWeeks' and each week's marker upcomingRows' (src/pickup-week.test.ts,
// src/account-weeks.test.ts), which also owns what each marker is. Here one case goes through the page, read by the
// values, forms and links in each row and card, and a row's line and badge, which the page picks by its marker, by
// their catalog lines (issue 211). The header is faked, so what is read
// of it is the call the page makes.
// Issue 243: History is the page's second list. Its rows are ./history.test.ts's, so a test that reads every row here reads the
// Upcoming column's.
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { createTranslator, type MessageKey } from "@core/i18n.js";
import type { Member } from "@core/members.js";
import { mealLabel } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { cutoffInstant, formatPickupDate, monthDay, pickupWeek, weekTitle, type ChangedWeek } from "@core/pickup-week.js";
import type { Card } from "@core/ports/payments.js";
import type { PendingSignup, SignupConfirmation } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { seasonPickupDays } from "@core/season.js";
import { signSession } from "@core/sign-in/session.js";
import { Badge, type BadgeKind } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Hint } from "../../../components/ui/hint";
import { addSupperClub, MENUS, SIZES } from "../../admin/subscribers-fixture";
import { emptyRequest } from "../../next-headers-fake";
import { ACCOUNT_CARD_PATH } from "../../paths";
import { alertTexts, attributesOf, screenMarkup, textsOf } from "../../screen-test-helpers";
import { SiteHeader } from "../../site-header";
import { SUBSCRIPTION_BADGES } from "../../subscription-badges";
import { payDeclinedWeek } from "../declined-fixture";
import { productLine } from "../product-line";
import { buyShare, SEASON, SHARE_PAID_AT } from "../share-fixture";
import { MARKER_BADGES } from "../week-markers";
import { historyColumn, listItems, upcomingColumn } from "./columns-fixture";
import UpcomingWeeks from "./page";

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
vi.mock("../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
// Issue 137: the row buttons' actions, each standing in for a server reference: React writes what `$$FORM_ACTION`
// gives as the form's `action`, so the markup names the action a button posts to. What they do is ./actions.test.ts's.
vi.mock("./actions", () => ({
  skipWeek: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_skipWeek", action: "skipWeek" }) }),
  unskipWeek: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_unskipWeek", action: "unskipWeek" }) }),
  switchMeal: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_switchMeal", action: "switchMeal" }) }),
}));

// Wednesday, February 3, 2027, noon in Cleveland. The calendar lists from the week of February 7 (its cutoff, the
// end of Monday, February 1, passed; its pickup to come) to April 25.
const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const sundaysFrom = (first: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => new Date(Date.parse(`${first}T00:00:00Z`) + i * 7 * DAY).toISOString().slice(0, 10));

const t = createTranslator("en");

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  vi.mocked(SiteHeader).mockClear();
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

const signup = (member: Member, firstWeek: string): Promise<PendingSignup> =>
  services.repo.savePendingSignup({
    memberId: member.id,
    productId: product.id,
    choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
    firstChargeCents: 4500,
    weeklyCents: 4500,
    pickupDate: firstWeek,
    consentText: "I agree to a weekly charge of $45.",
    consentAt: new Date("2026-12-01T17:00:00.000Z"),
  });

/** The card Square saved, on file from the signup's confirm (issue 254). */
const CARD: Card = { id: "ccof:card-1", brand: "VISA", last4: "1111", expMonth: 12, expYear: 2030 };

/** Ada, signed in, with an active subscription whose first week is `firstWeek`, a card on file unless null; its id. */
const subscribedAda = async (firstWeek = "2027-01-03", card: Card | null = CARD): Promise<string> => {
  const member = await ada();
  const rows = await signup(member, firstWeek);
  await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"), card ?? undefined);
  signIn(member);
  return rows.subscriptionId;
};

const CLOSED_AT = new Date("2027-02-02T15:00:00.000Z");
const close = (weekOf: string) => services.repo.closePickupWeek(product.id, weekOf, null, CLOSED_AT);

/** The week's title with its ordinary days, as the page's language writes it. */
const titleOf = (weekOf: string, changed: ChangedWeek | null = null): string => weekTitle(t, pickupWeek(product, weekOf, changed), "en");

/** The page's markup, and each Upcoming row's runs of text, in order. */
const render = async (): Promise<{ html: string; rows: string[][] }> => {
  const html = renderToStaticMarkup(await UpcomingWeeks());
  const rows = listItems(upcomingColumn(html)).map(textsOf);
  return { html, rows };
};

const rowTitled = (rows: string[][], title: string): string[] | undefined => rows.find((row) => row[0] === title);

describe("AC1 (issue 155) — who gets in", () => {
  // Issue 260: a member who never joined stays here; who counts as one is requireAccount's. The empty lines are the catalog's.
  it("AC7 (issue 260): a member who never joined is let in: an Upcoming card and a History card, each with no rows, and no Notice and no form", async () => {
    signIn(await ada());
    await expect(UpcomingWeeks()).resolves.toBeDefined();
    const { html } = await render();
    for (const column of [upcomingColumn(html), historyColumn(html)]) {
      expect(column.match(/<section\b/g)).toHaveLength(1);
      expect(listItems(column)).toEqual([]);
    }
    expect(alertTexts(html)).toEqual([]);
    expect(html).not.toContain("<form");
  });

  it("AC1: a subscribed member is let in: the page lists the current week", async () => {
    await subscribedAda();
    expect((await render()).rows.map((row) => row[0])).toContain(titleOf("2027-02-07"));
  });
});

describe("AC2 (issue 155) — the 12 weeks", () => {
  it("AC2: a member whose first week has passed sees 12 weeks, earliest first, from the current week, each titled", async () => {
    await subscribedAda("2027-01-03");
    expect((await render()).rows.map((row) => row[0])).toEqual(sundaysFrom("2027-02-07", 12).map((weekOf) => titleOf(weekOf)));
  });

  it("AC2: a member whose first week is later sees 12 weeks from it", async () => {
    await subscribedAda("2027-02-21");
    expect((await render()).rows.map((row) => row[0])).toEqual(sundaysFrom("2027-02-21", 12).map((weekOf) => titleOf(weekOf)));
  });

  it("AC2: a closed week that was moved is titled by its ordinary days, its move waiting for a reopen", async () => {
    const moved: ChangedWeek = { weekOf: "2027-03-14", closedAt: CLOSED_AT, note: null, firstDay: "2027-03-13", lastDay: "2027-03-14" };
    await services.repo.savePickupWeek(product.id, moved);
    await subscribedAda();
    const { rows } = await render();
    const titles = rows.map((row) => row[0]);
    expect(titles).toContain(titleOf("2027-03-14"));
    expect(titles).not.toContain(titleOf("2027-03-14", moved));
    // Closed with no charge: its line and the Closed badge, by their catalog lines.
    expect(rowTitled(rows, titleOf("2027-03-14"))?.slice(1, 3)).toEqual([t("account.weeks.closedNoCharge"), t("account.marker.closed")]);
  });
});

// Which marker each week takes is upcomingRows' (src/account-weeks.test.ts); here the coming week's charge day, the one
// value a marker's line carries, goes through the page. March 7 is coming, charged at the end of Monday, March 1.
describe("AC3 (issue 155) — a coming week's row", () => {
  // The whole page is coming weeks, so an ordinary one takes no badge and the badges mark what differs (Eric, PR #160).
  it("AC3: a coming week names the day it is charged, has no badge, then Skip posting the week", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-02-07", "paid", 4500);
    const { html, rows } = await render();
    const row = rowTitled(rows, titleOf(MAR_7));
    expect(row).toHaveLength(3);
    // Issue 230: the short month, so the line fits beside Skip on a phone.
    expect(row?.[1]).toBe(t("account.weeks.charged", { date: formatPickupDate("2027-03-01", "en", "short") }));
    expect(formsIn(html, titleOf(MAR_7))).toEqual([{ action: "skipWeek", week: MAR_7 }]);
  });
});

describe("AC9 (issue 155) — the header on Upcoming weeks", () => {
  it('AC9: the page opens with the site header, Upcoming weeks marked current: current "weeks"', async () => {
    await subscribedAda();
    await render();
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "weeks" }));
  });
});

// Issue 137: Skip and Unskip. Which week has which button is upcomingRows' (src/account-weeks.test.ts) and what a
// press does ./actions.test.ts's; here one row of each kind goes through the page. The new words are typed once,
// in the test of the criterion that brings them.

/** The class of each button in the row titled `title`, in order. */
const buttonClassesIn = (html: string, title: string): string[] => {
  const row = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? "").find((inner) => textsOf(inner)[0] === title);
  if (row === undefined) throw new Error(`no row titled ${title}`);
  return attributesOf(row, "button").map((button) => button.class ?? "");
};

/** The page drawn after a redirect back with `query`. */
const renderWith = async (query: { error?: string }): Promise<string> => renderToStaticMarkup(await UpcomingWeeks({ searchParams: Promise.resolve(query) }));

/** Each form in the row titled `title`: the action it posts to, and the `week` it posts. */
const formsIn = (html: string, title: string): { action: string; week: string }[] => {
  const row = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? "").find((inner) => textsOf(inner)[0] === title);
  if (row === undefined) throw new Error(`no row titled ${title}`);
  return [...row.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map(([, attrs = "", inner = ""]) => {
    const buttons = attributesOf(inner, "button");
    const action = buttons.find((button) => button.formaction !== undefined)?.formaction ?? attributesOf(`<form${attrs}>`, "form")[0]?.action ?? "";
    const week = [...attributesOf(inner, "input"), ...buttons].find((control) => control.name === "week")?.value ?? "";
    return { action, week };
  });
};

const MAR_7 = "2027-03-07";
const MAR_14 = "2027-03-14";

describe("AC1, AC6 (issue 137) — Skip and Unskip on the rows", () => {
  /** Ada's weeks with March 7 skipped: February 7 is Coming past its cutoff, March 14 Coming before it. */
  const arrange = async (): Promise<{ html: string; rows: string[][] }> => {
    const subscriptionId = await subscribedAda();
    await services.repo.skipWeek(subscriptionId, MAR_7);
    return render();
  };

  // Issue 230 (Eric, 2026-11-22): a Skipped week with Unskip takes no badge; its line says it, and Unskip is the strong button.
  it("AC6, issue 230: a Skipped week's Unskip is a form of its own, posting the week to unskipWeek; no badge, and Unskip is strong", async () => {
    const { html, rows } = await arrange();
    expect(rowTitled(rows, titleOf(MAR_7))?.slice(1)).toEqual([t("account.weeks.skipped"), t("account.weeks.unskip")]);
    expect(formsIn(html, titleOf(MAR_7))).toEqual([{ action: "unskipWeek", week: MAR_7 }]);
    expect(buttonClassesIn(html, titleOf(MAR_7))).toEqual(["btn-strong"]);
    expect(buttonClassesIn(html, titleOf(MAR_14))).toEqual(["btn-secondary"]);
  });

  it("AC6: a Coming week's Skip is a form of its own, posting the week to skipWeek", async () => {
    expect(formsIn((await arrange()).html, titleOf(MAR_14))).toEqual([{ action: "skipWeek", week: MAR_14 }]);
  });

  it("AC6: a Coming week whose cutoff has passed has no button: its line, naming the charge day, and nothing after", async () => {
    const { html, rows } = await arrange();
    const row = rowTitled(rows, titleOf("2027-02-07"));
    expect(row).toHaveLength(2);
    expect(row?.[1]).toContain(formatPickupDate("2027-02-01", "en", "short"));
    expect(formsIn(html, titleOf("2027-02-07"))).toEqual([]);
  });
});

describe("AC5 (issue 137) — a skipped Week credit week", () => {
  // Where the week credit lands then is upcomingRows' (src/account-weeks.test.ts); here the skipped week's Unskip.
  it("AC5: the Week credit week skipped is Skipped, with Unskip posting the week", async () => {
    // February 14 paid, then closed: its week credit lands on February 21, which is skipped, so on February 28.
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-02-14", "paid", 4500);
    await close("2027-02-14");
    await services.repo.skipWeek(subscriptionId, "2027-02-21");
    const { html, rows } = await render();
    expect(formsIn(html, titleOf("2027-02-21"))).toEqual([{ action: "unskipWeek", week: "2027-02-21" }]);
    // February 14 closed after it was paid, and February 28 the week credit's: each line and badge by its catalog line.
    expect(rowTitled(rows, titleOf("2027-02-14"))?.slice(1, 3)).toEqual([t("account.weeks.closedPaid"), t("account.marker.closed")]);
    expect(rowTitled(rows, titleOf("2027-02-28"))?.slice(1, 3)).toEqual([t("account.weeks.weekCredit"), t("account.marker.weekCredit")]);
  });
});

describe("AC3 (issue 137) — the cutoff Notice", () => {
  it("AC3: sent back with ?error=cutoff, the page shows the cutoff Notice", async () => {
    await subscribedAda();
    expect(alertTexts(await renderWith({ error: "cutoff" }))).toHaveLength(1);
  });

  it("AC3: with no error, or another one, there is no Notice", async () => {
    await subscribedAda();
    expect(alertTexts((await render()).html)).toEqual([]);
    expect(alertTexts(await renderWith({}))).toEqual([]);
    expect(alertTexts(await renderWith({ error: "nope" }))).toEqual([]);
  });
});

// Issue 139: a cancelled subscription's Upcoming weeks. That only paid rows stay, with no button, is upcomingRows'
// (src/account-weeks.test.ts); here one case goes through the page.
describe("AC5 (issue 139) — Upcoming weeks after a cancel", () => {
  it("AC5: only the paid weeks to come are listed, with no Skip or Unskip, and no Switch size or menu, even at ?switch=1", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-02-07", "paid", 4500);
    await services.repo.addLedgerRow(subscriptionId, "2027-03-07", "paid", 4500);
    await services.repo.skipWeek(subscriptionId, "2027-02-28");
    await services.repo.cancelSubscription(subscriptionId, NOW);
    for (const query of [{}, { switch: "1" }]) {
      const html = renderToStaticMarkup(await UpcomingWeeks({ searchParams: Promise.resolve(query) }));
      const rows = listItems(upcomingColumn(html)).map(textsOf);
      expect(rows.map((row) => row[0])).toEqual([titleOf("2027-02-07"), titleOf("2027-03-07")]);
      // A paid week: Paid, as its line and its badge.
      expect(rows[0]).toEqual([titleOf("2027-02-07"), t("account.marker.paid"), t("account.marker.paid")]);
      expect(html).not.toContain("<form");
      expect(attributesOf(html, "a").map((link) => link.href)).not.toContain("/account/weeks?switch=1");
    }
  });
});

// Issue 219: the meal card and its Switch moved to the account page (app/account/page.test.ts). The Notices
// and the week list stay, and are the tests above and below.
describe("AC7 (issue 219) — Upcoming weeks has no meal card", () => {
  it("AC7: the meal is not shown in the Upcoming column, and there is no Switch size or menu and no switch form, even at ?switch=1 with a switch week listed", async () => {
    await subscribedAda();
    for (const query of [{}, { switch: "1" }]) {
      const html = renderToStaticMarkup(await UpcomingWeeks({ searchParams: Promise.resolve(query) }));
      expect(textsOf(upcomingColumn(html)).join(" ")).not.toContain("3–4 people · Standard");
      expect(attributesOf(html, "a").map((link) => link.href ?? "").filter((href) => href.includes("switch="))).toEqual([]);
      // The mocked switchMeal names itself in the markup of any form posting to it.
      expect(html).not.toContain("switchMeal");
    }
  });
});

// Issue 198: a locked subscription's Upcoming weeks. Which week is Locked or Card declined, and that no week has a button
// while locked, is upcomingRows' (src/account-weeks.test.ts); Switch while locked, with the meal card, and when the
// declined Notice names its week are account home's (app/account/page.test.ts, issue 219). Here
// one locked case of each goes through the page, the unlocked ones being the tests above. A row's line and badge are read
// by their catalog lines and the badge's kind by what Badge draws for it; the Notice by its week, its button and where
// it sits.
describe("issue 198 — Upcoming weeks while locked", () => {
  const FEB_7 = "2027-02-07";
  const FEB_14 = "2027-02-14";

  /** Ada, signed in, subscribed from January 3, with March 7 skipped, then a declined row for `declinedOn`; her ids. */
  const lockedAda = async (declinedOn = FEB_7): Promise<{ memberId: string; subscriptionId: string }> => {
    const member = await ada();
    const rows = await signup(member, "2027-01-03");
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    await services.repo.skipWeek(rows.subscriptionId, MAR_7);
    await services.repo.addLedgerRow(rows.subscriptionId, declinedOn, "declined", 4500);
    signIn(member);
    return { memberId: member.id, subscriptionId: rows.subscriptionId };
  };

  /**
   * January 31 declined; the run at February 7's cutoff wrote February 7 a locked row; then, now, a card update paid
   * January 31. Nothing is declined any more.
   */
  const updatedAda = async (): Promise<void> => {
    const { memberId, subscriptionId } = await lockedAda("2027-01-31");
    await services.repo.addLedgerRow(subscriptionId, FEB_7, "locked", 0);
    await payDeclinedWeek(services.repo, memberId, subscriptionId, NOW);
  };

  /** The page drawn with `query`: its markup and each Upcoming row's runs. */
  const renderLocked = async (query: { switch?: string } = {}): Promise<{ html: string; rows: string[][] }> => {
    const html = renderToStaticMarkup(await UpcomingWeeks({ searchParams: Promise.resolve(query) }));
    const rows = listItems(upcomingColumn(html)).map(textsOf);
    return { html, rows };
  };

  /** The markup of the row titled `title`. */
  const rowMarkup = (html: string, title: string): string =>
    [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? "").find((inner) => textsOf(inner)[0] === title) ?? "";

  /** What Badge draws for `kind` with the catalog line `key`. */
  const badgeOf = (kind: BadgeKind, key: MessageKey): string => renderToStaticMarkup(createElement(Badge, { kind, children: t(key) }));

  it("AC1: no listed week has a Skip or Unskip: the page has no form, though a Coming and a Skipped week are before their cutoffs", async () => {
    await lockedAda();
    const { html } = await renderLocked();
    expect(html).not.toContain("<form");
  });

  it("AC5: the one Notice sits above the weeks card, names the declined week whose pickup is to come, and ends with a primary Update your card to /account/card", async () => {
    await lockedAda();
    const { html } = await renderLocked();
    const alerts = alertTexts(html);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain(t("account.card.declinedWeek", { week: titleOf(FEB_7) }));
    const notice = /<(\w+)\b[^>]*\brole="alert"[^>]*>([\s\S]*?)<\/\1>/.exec(html)?.[2] ?? "";
    expect(notice).toContain(renderToStaticMarkup(createElement(Button, { kind: "primary", href: ACCOUNT_CARD_PATH, children: t("account.updateCard") })));
    expect(html.indexOf('role="alert"')).toBeGreaterThan(-1);
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf("<section"));
  });

  it("AC20 (issue 254): while a card update's charge is out on the declined week, it is still Card declined, the one Notice names it and the week after is Locked", async () => {
    const { memberId, subscriptionId } = await lockedAda();
    await services.repo.setMemberSquareCustomer(memberId, "CUSTOMER_ADA");
    expect((await services.repo.claimCardUpdate(subscriptionId, new Date())).kind).toBe("claimed");
    const { html, rows } = await renderLocked();
    expect(alertTexts(html)).toHaveLength(1);
    expect(alertTexts(html)[0]).toContain(titleOf(FEB_7));
    expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.weeks.declined"), t(SUBSCRIPTION_BADGES.declined.key)]);
    expect(rowTitled(rows, titleOf(FEB_14))).toEqual([titleOf(FEB_14), t("account.noPickupLocked"), t("account.marker.locked")]);
  });

  it("AC6: a week after the declined week is Locked: the no-pickup line, the Locked badge of the locked kind, no charge day and no button", async () => {
    await lockedAda();
    const { html, rows } = await renderLocked();
    expect(rowTitled(rows, titleOf(FEB_14))).toEqual([titleOf(FEB_14), t("account.noPickupLocked"), t("account.marker.locked")]);
    expect(rowMarkup(html, titleOf(FEB_14))).toContain(badgeOf("locked", "account.marker.locked"));
  });

  // Issue 217: a Locked week's line is picked by the lock. While locked it is the no-pickup line; once a card update has
  // paid the declined week, a week still holding a locked row (DEC-042) says why it has no meal. Which weeks are Locked
  // is upcomingRows' and unchanged; a week after the declined week, while locked, is issue 198's AC6 above.
  describe("issue 217 — a Locked week's line", () => {
    it("AC1: still locked, a week holding a locked row is Locked: the no-pickup line, the Locked badge of the locked kind, and no button", async () => {
      // January 31 declined, February 7 a locked row, and no card update: the subscription is still locked.
      const { subscriptionId } = await lockedAda("2027-01-31");
      await services.repo.addLedgerRow(subscriptionId, FEB_7, "locked", 0);
      const { html, rows } = await renderLocked();
      expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.noPickupLocked"), t("account.marker.locked")]);
      expect(rowMarkup(html, titleOf(FEB_7))).toContain(badgeOf("locked", "account.marker.locked"));
      expect(formsIn(html, titleOf(FEB_7))).toEqual([]);
    });

    it("AC2: once a card update has paid the declined week, a week holding a locked row is Locked with the after-update line, the Locked badge of the locked kind, and no button", async () => {
      await updatedAda();
      const { html, rows } = await renderLocked();
      expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.weeks.lockedAfterUpdate"), t("account.marker.locked")]);
      expect(rowMarkup(html, titleOf(FEB_7))).toContain(badgeOf("locked", "account.marker.locked"));
      expect(formsIn(html, titleOf(FEB_7))).toEqual([]);
    });
  });

  it("AC11: the declined week is Card declined, as account home's badge: its line, no charge day and no button", async () => {
    await lockedAda();
    const { html, rows } = await renderLocked();
    expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.weeks.declined"), t(SUBSCRIPTION_BADGES.declined.key)]);
    expect(rowMarkup(html, titleOf(FEB_7))).toContain(badgeOf(SUBSCRIPTION_BADGES.declined.kind, SUBSCRIPTION_BADGES.declined.key));
  });

  it("AC11: closed by an admin, the declined week is Closed, and the subscription stays locked: the Notice still shows, and the next week is Locked", async () => {
    await lockedAda();
    await close(FEB_7);
    const { html, rows } = await renderLocked();
    expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.weeks.closedNoCharge"), t("account.marker.closed")]);
    expect(alertTexts(html)).toHaveLength(1);
    expect(rowTitled(rows, titleOf(FEB_14))).toEqual([titleOf(FEB_14), t("account.noPickupLocked"), t("account.marker.locked")]);
  });

  it("AC13: once a card update pays the declined week, it is Paid, as any paid week; guards AC11", async () => {
    const { memberId, subscriptionId } = await lockedAda();
    await payDeclinedWeek(services.repo, memberId, subscriptionId, NOW);
    const { rows } = await renderLocked();
    expect(rowTitled(rows, titleOf(FEB_7))).toEqual([titleOf(FEB_7), t("account.marker.paid"), t("account.marker.paid")]);
  });

  // Issue 219: its Switch clause moved to app/account/page.test.ts with the meal card.
  it("AC14: once a card update pays the declined week, a week with no locked row has Skip again, and there is no Notice; guards AC1 and AC5", async () => {
    await updatedAda();
    const { html } = await renderLocked();
    expect(formsIn(html, titleOf(FEB_14))).toEqual([{ action: "skipWeek", week: FEB_14 }]);
    expect(alertTexts(html)).toEqual([]);
  });
});

// Issue 254: the no-card Notice. Whether a subscription needs a card is the repository's (needsCard, owned by
// src/adapters/signup-contract.ts and postgres-product.test.ts); here one present and one absent case through the page.
describe("AC17 (issue 254) — the no-card Notice on Upcoming weeks", () => {
  /** Whether one of the page's Notices holds a primary link to /account/card; its words are not read. */
  const noticeAsksForACard = (html: string): boolean => {
    const primary = attributesOf(renderToStaticMarkup(createElement(Button, { kind: "primary", href: "/account/card", children: "x" })), "a")[0];
    expect(primary?.class).toBeDefined();
    return [...html.matchAll(/<(\w+)\b[^>]*\brole="alert"[^>]*>([\s\S]*?)<\/\1>/g)].some(([, , inner = ""]) =>
      attributesOf(inner, "a").some((link) => link.href === "/account/card" && link.class === primary?.class),
    );
  };

  it("AC17: an active subscription with no card on file and no declined row: a Notice holds a primary link to /account/card", async () => {
    await subscribedAda("2027-01-03", null);
    expect(noticeAsksForACard((await render()).html)).toBe(true);
  });

  it("AC17: with a card on file whose brand and last four are not stored, there is none", async () => {
    await subscribedAda();
    vi.spyOn(services.repo, "findSubscriptionCard").mockResolvedValue(null);
    const { html } = await render();
    expect(noticeAsksForACard(html)).toBe(false);
    expect(alertTexts(html)).toEqual([]);
  });
});

// Issue 243: Upcoming weeks and History on one page. The columns side by side, and where the History link scrolls, are the
// browser's (e2e/account-weeks.spec.ts); what each list's rows hold is the tests above and ./history.test.ts's.
/** Each card's runs of text, in order. A Card is a <section>, and none holds another. */
const cardTexts = (markup: string): string[][] => [...markup.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/g)].map((match) => textsOf(match[1] ?? ""));

describe("AC1 (issue 243) — the Upcoming list, then the History list", () => {
  it("AC1: the page lists the 12 upcoming weeks, then in the History column the past weeks, newest first", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 4500);
    const { html } = await render();
    const titles = (markup: string) => listItems(markup).map((row) => textsOf(row)[0]);
    const past = ["2027-01-10", "2027-01-03"].map((weekOf) => titleOf(weekOf));
    expect(titles(html)).toEqual([...sundaysFrom("2027-02-07", 12).map((weekOf) => titleOf(weekOf)), ...past]);
    expect(titles(historyColumn(html))).toEqual(past);
  });

  it("AC1: with no past weeks the History column has its h2, and one card with no list that holds the empty line", async () => {
    await subscribedAda("2027-02-07");
    const history = historyColumn((await render()).html);
    expect(attributesOf(history, "h2")).toHaveLength(1);
    expect(cardTexts(history)).toEqual([[t("account.history.empty")]]);
    expect(attributesOf(history, "ul")).toEqual([]);
  });
});

// Which Notice shows when is declinedNotice's and the tests above; here where each stands, one case of each.
describe("AC3 (issue 243) — the notices are in the Upcoming column, above its card, and with none each card comes straight after its title", () => {
  /** The Upcoming column's markup before its one card. */
  const aboveCard = (html: string): string => {
    const column = upcomingColumn(html);
    expect(attributesOf(column, "section")).toHaveLength(1);
    return column.slice(0, column.indexOf("<section"));
  };

  it.each<[string, () => Promise<string>]>([
    [
      "declined",
      async () => {
        await services.repo.addLedgerRow(await subscribedAda(), "2027-02-07", "declined", 4500);
        return (await render()).html;
      },
    ],
    [
      "no-card",
      async () => {
        await subscribedAda("2027-01-03", null);
        return (await render()).html;
      },
    ],
    [
      "cutoff",
      async () => {
        await subscribedAda();
        return renderWith({ error: "cutoff" });
      },
    ],
  ])("AC3: the %s Notice", async (_which, arrange) => {
    const html = await arrange();
    expect(alertTexts(historyColumn(html))).toEqual([]);
    expect(alertTexts(aboveCard(html))).toHaveLength(1);
  });

  it("AC3: with no notice, nothing is between a column's title and its card, so the two cards start level", async () => {
    await subscribedAda();
    const { html } = await render();
    const history = historyColumn(html);
    expect(textsOf(aboveCard(html).split("</h1>")[1] ?? "no title")).toEqual([]);
    expect(textsOf(history.slice(0, history.indexOf("<section")).split("</h2>")[1] ?? "no title")).toEqual([]);
  });
});

// With a paid week to come the card stands, with that week: AC5 (issue 139) above.
describe("AC7 (issue 243) — a cancelled member with no paid week to come", () => {
  it("AC7: the Upcoming card holds the empty line and no list, and History still has its card", async () => {
    const subscriptionId = await subscribedAda();
    await services.repo.cancelSubscription(subscriptionId, NOW);
    const { html, rows } = await render();
    expect(rows).toEqual([]);
    expect(cardTexts(upcomingColumn(html))).toEqual([[t("account.weeks.empty")]]);
    expect(attributesOf(upcomingColumn(html), "ul")).toEqual([]);
    expect(attributesOf(historyColumn(html), "section")).toHaveLength(1);
  });
});

// Issue 243, from issue 244: a week's menu in its row. One member's dishes on a menu are memberDishes' (src/menus.test.ts),
// the set in effect for a week findOptionsForWeeks' (src/adapters/week-credit-contract.ts), the week a credit's meal reads
// upcomingRows' (src/account-weeks.test.ts) and the element Disclosure's; here each goes through the page.
describe("issue 243 — the menus on the weeks", () => {
  const FEB_7 = "2027-02-07";
  const FEB_14 = "2027-02-14";
  const FEB_21 = "2027-02-21";
  const FEB_28 = "2027-02-28";
  const SENT_AT = new Date("2027-02-03T15:00:00.000Z");
  const STANDARD_DISHES = ["Squash soup", "Rye bread"];
  const VEGAN_DISHES = ["Lentil soup", "Corn bread"];

  beforeEach(() => {
    services.repo = new InMemoryRepository();
    product = addSupperClub(services.repo, { optionTypes: [SIZES, { ...MENUS, menuTexts: true }] });
  });

  /** The id of the option called `name`. */
  const optionId = (name: string): string => product.optionTypes.flatMap((type) => type.options).find((option) => option.name === name)?.id ?? "no such option";

  /**
   * A menu called `name` put on `weeks` (issue 321): `dishes` in kind order, each the kind's dish and, when given, its Vegan
   * swap. By default Standard's dishes, each swapped for Vegan's.
   */
  const putMenu = async (weeks: string[], name = "Autumn harvest", dishes: [string, string?][] = STANDARD_DISHES.map((dish, at) => [dish, VEGAN_DISHES[at]])): Promise<void> => {
    const kinds = await services.repo.listDishKinds();
    const menu = await services.repo.createMenu({
      name,
      dishes: dishes.map(([dish, swap], at) => ({ kindId: kinds[at]?.id ?? `no kind ${at}`, name: dish, swaps: swap === undefined ? {} : { [optionId("Vegan")]: swap } })),
    });
    for (const weekOf of weeks) expect(await services.repo.assignWeekMenu(product.id, weekOf, menu.id)).toBe(true);
  };

  /** Ada, who picked 3–4 people, Standard, switched to Vegan from `fromWeek` on. */
  const switchToVegan = async (subscriptionId: string, fromWeek: string): Promise<void> => {
    const choices = Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options.find((option) => ["3–4 people", "Vegan"].includes(option.name))?.id ?? "no such option"]));
    expect(await services.repo.switchPicks(subscriptionId, choices, fromWeek, 8000)).toBe("switched");
  };

  type Rolldown = { week: string; line: string | undefined; name: string; open: boolean; lines: string[]; dishes: string[] };

  /** Each Upcoming row's rolldown, in order: its week's title and line, its name, whether it is open, its lines of text and the dishes it lists. */
  const rolldowns = async (): Promise<Rolldown[]> =>
    listItems(upcomingColumn((await render()).html)).flatMap((row) => {
      const [week = "", line] = textsOf(row);
      return [...row.matchAll(/(<details\b[^>]*>)\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, tag = "", summary = "", body = ""]) => ({
        week,
        line,
        name: textsOf(summary).join(" "),
        open: attributesOf(tag, "details").some((details) => "open" in details),
        lines: textsOf(body),
        dishes: listItems(body).map((dish) => textsOf(dish).join(" ")),
      }));
    });

  /** Each rolldown as its week's title and its dishes. */
  const dishesByWeek = async () => (await rolldowns()).map(({ week, dishes }) => [week, dishes]);

  describe("AC8 — a week's rolldown", () => {
    it.each([
      ["before its menu email has gone out", null],
      ["after its menu email has gone out", SENT_AT],
    ])("AC8: a week with a menu has one rolldown, named by the menu and holding the dishes of the member's own choice, %s; no other choice's dishes are on the page", async (_when, sentAt) => {
      await subscribedAda();
      await putMenu([FEB_7]);
      if (sentAt) expect(await services.repo.markWeekMenuSent(product.id, FEB_7, sentAt)).toBe(true);
      expect(await rolldowns()).toEqual([expect.objectContaining({ week: titleOf(FEB_7), name: expect.stringContaining("Autumn harvest"), dishes: STANDARD_DISHES })]);
      expect(textsOf((await render()).html).filter((text) => VEGAN_DISHES.includes(text))).toEqual([]);
    });
  });

  describe("AC9 — the choice in effect for the week", () => {
    it("AC9: after a switch, a week before it starts shows the old choice's dishes, and the weeks from it on the new one's", async () => {
      await switchToVegan(await subscribedAda(), FEB_21);
      await putMenu([FEB_14, FEB_21, FEB_28]);
      expect(await dishesByWeek()).toEqual([
        [titleOf(FEB_14), STANDARD_DISHES],
        [titleOf(FEB_21), VEGAN_DISHES],
        [titleOf(FEB_28), VEGAN_DISHES],
      ]);
    });

    it("AC9: a week an unspent week credit lands on shows the dishes of the picks for the week it was granted for, not those switched to since", async () => {
      const subscriptionId = await subscribedAda();
      await services.repo.addLedgerRow(subscriptionId, FEB_14, "paid", 4500);
      await close(FEB_14);
      await switchToVegan(subscriptionId, FEB_21);
      await putMenu([FEB_21, FEB_28]);
      expect((await rolldowns()).map(({ week, line, dishes }) => [week, line === t("account.weeks.weekCredit"), dishes])).toEqual([
        [titleOf(FEB_21), true, STANDARD_DISHES],
        [titleOf(FEB_28), false, VEGAN_DISHES],
      ]);
    });

    it("AC9: a week a week credit has already paid shows the dishes of the paid row's own picks, not those switched to since", async () => {
      const subscriptionId = await subscribedAda();
      await services.repo.addLedgerRow(subscriptionId, FEB_7, "paid", 4500);
      await close(FEB_7);
      await switchToVegan(subscriptionId, FEB_14);
      expect((await services.repo.enrolWeek(product.id, FEB_14, cutoffInstant(product, FEB_14), 0)).byWeekCredit).toHaveLength(1);
      await putMenu([FEB_14, FEB_21]);
      expect((await rolldowns()).map(({ week, line, dishes }) => [week, line === t("account.weeks.weekCredit"), dishes])).toEqual([
        [titleOf(FEB_14), true, STANDARD_DISHES],
        [titleOf(FEB_21), false, VEGAN_DISHES],
      ]);
    });
  });

  describe("AC10 — which weeks have a rolldown", () => {
    it("AC10: Paid, Week credit, Skipped and Coming weeks with a menu have one; a closed week with a menu and a week with none do not", async () => {
      // February 14 paid, then closed: its week credit lands on February 21. March 14 has no menu.
      const subscriptionId = await subscribedAda();
      await services.repo.addLedgerRow(subscriptionId, FEB_7, "paid", 4500);
      await services.repo.addLedgerRow(subscriptionId, FEB_14, "paid", 4500);
      await close(FEB_14);
      await services.repo.skipWeek(subscriptionId, FEB_28);
      await putMenu([FEB_7, FEB_14, FEB_21, FEB_28, MAR_7]);
      expect((await rolldowns()).map(({ week, line }) => [week, line])).toEqual([
        [titleOf(FEB_7), t("account.marker.paid")],
        [titleOf(FEB_21), t("account.weeks.weekCredit")],
        [titleOf(FEB_28), t("account.weeks.skipped")],
        [titleOf(MAR_7), t("account.weeks.charged", { date: formatPickupDate("2027-03-01", "en", "short") })],
      ]);
    });

    it("AC10: Declined and Locked weeks with a menu have one", async () => {
      await services.repo.addLedgerRow(await subscribedAda(), FEB_7, "declined", 4500);
      await putMenu([FEB_7, FEB_14]);
      expect((await rolldowns()).map(({ week, line }) => [week, line])).toEqual([
        [titleOf(FEB_7), t("account.weeks.declined")],
        [titleOf(FEB_14), t("account.noPickupLocked")],
      ]);
    });

    it("AC10: a menu with no dishes gives no rolldown, and the first one after it is open", async () => {
      await subscribedAda();
      await putMenu([FEB_7], "Empty week", []);
      await putMenu([FEB_14]);
      expect((await rolldowns()).map(({ week, open }) => [week, open])).toEqual([[titleOf(FEB_14), true]]);
    });
  });

  // Issue 321, AC7: the member's own meal's dishes, what mealDish gives it (src/menus.test.ts): one swapped and one
  // unswapped case through the page. Kind order is the repository's: one case of it, a sixth kind added by SQL.
  describe("AC7 (issue 321) — a member's own meal's dishes", () => {
    it("AC7 (issue 321): a member whose meal is Vegan gets Vegan's swap where a dish has one and the dish where it has none, in kind order", async () => {
      await switchToVegan(await subscribedAda(), FEB_14);
      await putMenu([FEB_14], "Harvest", [["Squash soup", "Lentil soup"], ["Rye bread"]]);
      expect(await dishesByWeek()).toEqual([[titleOf(FEB_14), ["Lentil soup", "Rye bread"]]]);
    });

    it("AC9 (issue 321): a dish for a sixth kind added by SQL is listed after the dishes of the kinds before it", async () => {
      await subscribedAda();
      const dessert = services.repo.addDishKind({ name: "Dessert", position: 6 });
      const [protein] = await services.repo.listDishKinds();
      const menu = await services.repo.createMenu({
        name: "Harvest",
        dishes: [
          { kindId: dessert.id, name: "Apple cake", swaps: {} },
          { kindId: protein?.id ?? "no protein", name: "Squash soup", swaps: {} },
        ],
      });
      expect(await services.repo.assignWeekMenu(product.id, FEB_7, menu.id)).toBe(true);
      expect(await dishesByWeek()).toEqual([[titleOf(FEB_7), ["Squash soup", "Apple cake"]]]);
    });
  });

  describe("AC11 — the one open when the page loads", () => {
    it("AC11: the current week's rolldown is open and every other is closed", async () => {
      await subscribedAda();
      await putMenu([FEB_7, FEB_14, FEB_21]);
      expect((await rolldowns()).map(({ week, open }) => [week, open])).toEqual([
        [titleOf(FEB_7), true],
        [titleOf(FEB_14), false],
        [titleOf(FEB_21), false],
      ]);
    });

    it("AC11: with the current week closed, its menu kept, and the next with no menu, the first listed week with a rolldown is open and the other closed", async () => {
      await subscribedAda();
      await close(FEB_7);
      await putMenu([FEB_7, FEB_21, FEB_28]);
      expect((await rolldowns()).map(({ week, open }) => [week, open])).toEqual([
        [titleOf(FEB_21), true],
        [titleOf(FEB_28), false],
      ]);
    });
  });

  describe("AC12 — the Proposed line", () => {
    // February 7's cutoff, the end of Monday, February 1, has passed, and February 14's is to come: the line ends at the email.
    it("AC12: a menu's first line is the Proposed line while that week's menu email has not gone out, and it has no such line once it has, one menu on both weeks", async () => {
      await subscribedAda();
      await putMenu([FEB_7, FEB_14]);
      expect(await services.repo.markWeekMenuSent(product.id, FEB_14, SENT_AT)).toBe(true);
      expect((await rolldowns()).map(({ week, lines }) => [week, lines])).toEqual([
        [titleOf(FEB_7), [t("account.weeks.menuProposed"), ...STANDARD_DISHES]],
        [titleOf(FEB_14), STANDARD_DISHES],
      ]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Issue 289: a member with a paid share in the current season and no Supper Club subscription. Which share is held is
// loadShare's and which season is current findSeason's (app/csa/season.test.ts); here the page draws what they give. The
// Upcoming card's lines and the History row's line are the page's choice for this member over the never-joined member's, so
// they are read by their catalog lines; the first pickup line is sharePickupLines' (src/pickup-week.test.ts), so here its date.

/** Every run of white space, a non-breaking one included, one space. */
const flat = (text: string): string => text.replace(/\s+/g, " ");

/** The markup inside each Card (a `<section>`), in order. */
const cardsIn = (markup: string): string[] => [...markup.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/g)].map((match) => match[1] ?? "");

/** The text of each Hint in `markup`: each span carrying the class a Hint draws, read to its own closing tag, spaces flattened. */
const hintTexts = (markup: string): string[] => {
  const hintClass = attributesOf(renderToStaticMarkup(createElement(Hint, { children: "x" })), "span")[0]?.class;
  expect(hintClass).toBeDefined();
  const tags = [...markup.matchAll(/<(\/?)span\b([^>]*)>/g)];
  return tags.flatMap((tag, at) => {
    if (tag[1] !== "" || attributesOf(`<span${tag[2] ?? ""}>`, "span")[0]?.class !== hintClass) return [];
    let depth = 0;
    for (const next of tags.slice(at)) {
      depth += next[1] === "" ? 1 : -1;
      if (depth === 0) return [flat(textsOf(markup.slice(tag.index + tag[0].length, next.index)).join(" "))];
    }
    return [];
  });
};

describe("AC3, AC4 (issue 289) — Upcoming weeks for a member with a share and no Supper Club", () => {
  let season: ProductWithOptions;

  beforeEach(() => {
    season = services.repo.addProduct(SEASON);
  });

  /** Ada, signed in at the clock's time, with a paid Full share and no Supper Club subscription; the share's confirmation. */
  const shareOnlyAda = async (): Promise<SignupConfirmation> => {
    const member = await ada();
    const confirmation = await buyShare(services.repo, member, season);
    signIn(member);
    return confirmation;
  };

  it("AC3: the Upcoming card holds no row and not the empty line: the share's body line, then one Hint of the share's line followed by the first pickup's date", async () => {
    const confirmation = await shareOnlyAda();
    const { html, rows } = await render();
    const column = upcomingColumn(html);
    expect(rows).toEqual([]);
    expect(attributesOf(column, "ul")).toEqual([]);
    const cards = cardsIn(column);
    expect(cards).toHaveLength(1);
    const card = cards[0] ?? "";
    expect(textsOf(card)).not.toContain(t("account.weeks.empty"));
    expect(textsOf(card)[0]).toBe(t("account.weeks.shareEmpty"));
    const soon = t("account.weeks.shareSoon");
    const hints = hintTexts(card).filter((hint) => hint.startsWith(soon));
    expect(hints).toHaveLength(1);
    expect(hints[0]?.slice(soon.length)).toContain(flat(formatPickupDate(confirmation.firstDay, "en")));
  });

  // "Any day from chargedDate on" (the spec's Lead line): from the charge's own Cleveland day to the season's last pickup day.
  // After it loadShare gives null, the past-season fallback (Phase 4).
  it.each<[string, Date]>([
    ["on the day it was paid, a minute after", new Date(SHARE_PAID_AT.getTime() + 60_000)],
    ["months before its first pickup week", NOW],
    ["once its first pickup week has passed", new Date("2027-07-14T16:00:00.000Z")],
    // 03:30 UTC on October 27 is 23:30 on Tuesday, October 26 in Cleveland (EDT): the season's last pickup day.
    ["late on the season's last pickup day", new Date("2027-10-27T03:30:00.000Z")],
  ])("AC4: %s, History holds exactly the share's one row: the season's name, the size, the paid badge and the charge, then the share's paid line carrying the day it was paid", async (_when, at) => {
    expect(seasonPickupDays(season)?.last).toBe("2027-10-26");
    vi.setSystemTime(at);
    const confirmation = await shareOnlyAda();
    const history = historyColumn((await render()).html);
    const paid = monthDay(confirmation.chargedDate, "en");
    const rows = listItems(history).map(textsOf);
    expect(rows).toEqual([
      [
        season.name,
        mealLabel(confirmation.options),
        t(MARKER_BADGES.paid.key),
        formatUsdWhole(confirmation.firstChargeCents),
        t("account.history.sharePaid", { date: paid }),
      ],
    ]);
    expect(flat(rows[0]?.at(-1) ?? "")).toContain(flat(paid));
    expect(listItems(history)[0]).toContain(renderToStaticMarkup(createElement(Badge, { kind: MARKER_BADGES.paid.kind, children: t(MARKER_BADGES.paid.key) })));
    expect(textsOf(history)).not.toContain(t("account.history.empty"));
  });
});

// ---------------------------------------------------------------------------------------------
// Issue 290: a member holding both products, a Supper Club subscription and a paid share in the current season. Who holds
// both is holdsBoth's (../subscriber.test.ts, which runs its edges); here one accepted case of each criterion goes through
// the page, and the rejected one, a Supper Club member with no share, is the tests above, which read each row whole. The
// product line is productLine's (../product-line.test.ts), so a row's first line is read against what it draws, and its
// values, the product's name and the meal, as values. Which picks are in effect for a week is findOptionsForWeeks' and
// listMemberWeeks' (src/adapters/week-credit-contract.ts) and the week a credit's meal reads upcomingRows'
// (src/account-weeks.test.ts); here each goes through the page, as the menus' tests above do.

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

describe("AC2, AC3, AC5 (issue 290) — Upcoming weeks for a member holding both", () => {
  const FEB_7 = "2027-02-07";
  const FEB_14 = "2027-02-14";
  const FEB_21 = "2027-02-21";
  const FEB_28 = "2027-02-28";
  const STANDARD = "3–4 people · Standard";
  const VEGAN = "3–4 people · Vegan";

  let season: ProductWithOptions;

  beforeEach(() => {
    season = services.repo.addProduct(SEASON);
  });

  /** Ada, signed in, subscribed from January 3 (3–4 people, Standard) with a card on file, and holding a paid Full share; her subscription's id and the share's confirmation. */
  const bothAda = async (): Promise<{ subscriptionId: string; share: SignupConfirmation }> => {
    const member = await ada();
    const rows = await signup(member, "2027-01-03");
    await services.repo.confirmSignupRows(rows.ledgerId, `PAYMENT_${rows.ledgerId}`, rows.amountCents, new Date("2026-12-01T17:00:05.000Z"), CARD);
    const share = await buyShare(services.repo, member, season);
    signIn(member);
    return { subscriptionId: rows.subscriptionId, share };
  };

  /** Ada's picks switched to 3–4 people, Vegan, from `fromWeek` on. */
  const switchToVegan = async (subscriptionId: string, fromWeek: string): Promise<void> => {
    const choices = Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options.find((option) => ["3–4 people", "Vegan"].includes(option.name))?.id ?? "no such option"]));
    expect(await services.repo.switchPicks(subscriptionId, choices, fromWeek, 8000)).toBe("switched");
  };

  /** What productLine draws for the Supper Club and `meal`, as screenMarkup reads it. */
  const productLineOf = (meal: string): string => screenMarkup(renderToStaticMarkup(createElement(Fragment, null, productLine(t, product.name, meal))));

  /** Each Upcoming row as its title and the markup of its Hints, in order. */
  const upcomingRows = async (): Promise<{ title: string; hints: string[] }[]> =>
    listItems(upcomingColumn((await render()).html)).map((row) => ({ title: textsOf(row)[0] ?? "", hints: hintMarkups(row) }));

  /** The row's first line holds the product line for `meal`: what productLine draws, carrying the product's name and the meal as values. */
  const expectProductLine = (row: { title: string; hints: string[] } | undefined, meal: string): void => {
    expect(row, "no such row").toBeDefined();
    const first = row?.hints[0] ?? "";
    expect(first).toBe(productLineOf(meal));
    const text = flat(textsOf(first).join(" "));
    expect(text).toContain(product.name);
    expect(text).toContain(meal);
  };

  const rowOf = (rows: { title: string; hints: string[] }[], weekOf: string) => rows.find((row) => row.title === titleOf(weekOf));

  it("AC2: each row's first line is the product line, naming the product and the meal in effect for its week after a switch, and its status line is the second", async () => {
    const { subscriptionId } = await bothAda();
    await switchToVegan(subscriptionId, FEB_21);
    const rows = await upcomingRows();
    const weeks = sundaysFrom(FEB_7, 12);
    expect(rows.map((row) => row.title)).toEqual(weeks.map((weekOf) => titleOf(weekOf)));
    for (const weekOf of weeks) {
      const row = rowOf(rows, weekOf);
      expectProductLine(row, weekOf < FEB_21 ? STANDARD : VEGAN);
      // A coming week's status line names the Monday it is charged at the end of: lineOf's, as before.
      const charged = new Date(Date.parse(`${weekOf}T00:00:00Z`) - 6 * DAY).toISOString().slice(0, 10);
      expect(flat(textsOf(row?.hints[1] ?? "").join(" "))).toBe(flat(t("account.weeks.charged", { date: formatPickupDate(charged, "en", "short") })));
      expect(row?.hints).toHaveLength(2);
    }
  });

  it("AC2: a week a week credit has already paid names its paid row's picks, not those switched to since", async () => {
    const { subscriptionId } = await bothAda();
    await services.repo.addLedgerRow(subscriptionId, FEB_7, "paid", 4500);
    await close(FEB_7);
    await switchToVegan(subscriptionId, FEB_14);
    expect((await services.repo.enrolWeek(product.id, FEB_14, cutoffInstant(product, FEB_14), 0)).byWeekCredit).toHaveLength(1);
    const rows = await upcomingRows();
    expectProductLine(rowOf(rows, FEB_14), STANDARD);
    expect(flat(textsOf(rowOf(rows, FEB_14)?.hints[1] ?? "").join(" "))).toBe(flat(t("account.weeks.weekCredit")));
    expectProductLine(rowOf(rows, FEB_21), VEGAN);
  });

  it("AC2: a week an unspent week credit lands on names the picks for the week it was granted for, not those switched to since", async () => {
    // February 14 paid, then closed: its week credit lands on February 21.
    const { subscriptionId } = await bothAda();
    await services.repo.addLedgerRow(subscriptionId, FEB_14, "paid", 4500);
    await close(FEB_14);
    await switchToVegan(subscriptionId, FEB_21);
    const rows = await upcomingRows();
    expectProductLine(rowOf(rows, FEB_21), STANDARD);
    expect(flat(textsOf(rowOf(rows, FEB_21)?.hints[1] ?? "").join(" "))).toBe(flat(t("account.weeks.weekCredit")));
    expectProductLine(rowOf(rows, FEB_28), VEGAN);
  });

  /** The one Upcoming card's markup. */
  const upcomingCard = (html: string): string => {
    const cards = cardsIn(upcomingColumn(html));
    expect(cards).toHaveLength(1);
    return cards[0] ?? "";
  };

  /** The Hint carries the share's values: the season's name, the size, and the first pickup's date. */
  const expectShareHint = (hint: string | undefined, share: SignupConfirmation): void => {
    expect(hint, "no share Hint").toBeDefined();
    expect(hint).toContain(season.name);
    expect(hint).toContain(mealLabel(share.options));
    expect(hint).toContain(flat(formatPickupDate(share.firstDay, "en")));
  };

  it("AC3: below the Supper Club list, the Upcoming card holds one Hint carrying the season's name, the share's size and its first pickup date", async () => {
    const { share } = await bothAda();
    const card = upcomingCard((await render()).html);
    expect(listItems(card)).toHaveLength(12);
    const below = card.slice(card.lastIndexOf("</ul>"));
    expect(hintTexts(below)).toHaveLength(1);
    expectShareHint(hintTexts(below)[0], share);
    expect(hintTexts(card.slice(0, card.lastIndexOf("</ul>"))).filter((hint) => hint.includes(season.name))).toEqual([]);
  });

  it("AC3: a cancelled member with no week still to come: the card holds the empty line, then the one share Hint, and no list", async () => {
    const { subscriptionId, share } = await bothAda();
    await services.repo.cancelSubscription(subscriptionId, NOW);
    const card = upcomingCard((await render()).html);
    expect(attributesOf(card, "ul")).toEqual([]);
    const hints = hintTexts(card);
    expect(hints).toHaveLength(2);
    expect(hints[0]).toBe(flat(t("account.weeks.empty")));
    expectShareHint(hints[1], share);
  });

  it("AC3: with a Supper Club subscription and no share, nothing follows the list in the Upcoming card", async () => {
    await subscribedAda();
    const card = upcomingCard((await render()).html);
    expect(listItems(card)).toHaveLength(12);
    expect(textsOf(card.slice(card.lastIndexOf("</ul>")))).toEqual([]);
  });

  it("AC5: a share-only member's Upcoming card holds one Hint, the share-only one, and no Supper Club row", async () => {
    const member = await ada();
    await buyShare(services.repo, member, season);
    signIn(member);
    const card = upcomingCard((await render()).html);
    expect(listItems(card)).toEqual([]);
    const hints = hintTexts(card);
    expect(hints).toHaveLength(1);
    expect(hints[0]?.startsWith(t("account.weeks.shareSoon"))).toBe(true);
  });
});
