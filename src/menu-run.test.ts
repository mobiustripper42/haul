// Issue 141: the menu run over an InMemoryRepository and a FakeEmail. Owned here: which week is current and what menu it
// holds (`currentWeekMenu`, which the menu page reads too), the email weekday read from the env (`menuEmailWeekday`),
// when the week's menu email goes out and to whom, the stamp that makes it once, the missing-menu reminder and the event
// that makes it once a day, and which email each recipient gets, checked against renderEmail. Which rows a week
// makes and their picks are the repository's (`listWeekMade`, src/adapters/menu-contract.ts); the email date's edges are
// menuEmailDate's (src/pickup-week.test.ts); the off link's token is src/menu-email-link.test.ts's.
//
// The Supper Club's weeks: January 17's cutoff date is Monday the 11th, so with MENU_EMAIL_WEEKDAY 4 its email goes out
// on Thursday the 14th. On the 14th the current week is January 17, January 10's last pickup day (the 11th) having passed.
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import { noteBlock, renderEmail } from "./email-templates.js";
import { createTranslator, type Language } from "./i18n.js";
import { menuEmailOffLink, menuEmailTokenMatches } from "./menu-email-link.js";
import * as menuRunModule from "./menu-run.js";
import { currentWeekMenu, menuEmailWeekday, runMenuRun, type MenuRunDeps, type MenuRunReport } from "./menu-run.js";
import type { Member } from "./members.js";
import { mealTitle, menuOptions, type DishKind, type Menu } from "./menus.js";
import { addDays, formatPickupDate, pickupWeek, pickupWhereLine, weekdayName, weekTitle, type PickupWeek } from "./pickup-week.js";
import { EmailSendError, type EmailMessage } from "./ports/email.js";
import { priceOfChoices, type ProductWithOptions } from "./products.js";
import { errorFields, recordingEmail } from "./record-event.js";

const FIRST = "2027-01-03";
const WEEK = "2027-01-17";
const NEXT = "2027-01-24";
const LATER = "2027-01-31";
const SIGNED_UP_AT = new Date("2026-12-01T15:00:00.000Z");
/** Thursday January 14, 15:00 in Cleveland: January 17's email day, with MENU_EMAIL_WEEKDAY 4. */
const RUN_AT = new Date("2027-01-14T20:00:00.000Z");
const THURSDAY = 4;
const SITE_URL = "https://members.example.test";
const ACCOUNT_WEEKS_URL = "https://members.example.test/account/weeks";
/** Issue 291, AC13: the Supper Club's Weeks under its product, the link the run builds for the admins' alerts. */
const adminWeeksUrl = (): string => `${SITE_URL}/admin/products/${product.id}/weeks`;
const SECRET = "s".repeat(32) + "-test-secret";
/** The autumn menu's two meals and their dishes, in position order, as the email's menus value (issue 321: Lentil soup is Vegan's swap). */
const AUTUMN_MENUS = "Standard\nSquash soup\nRye bread\n\nVegan\nLentil soup\nRye bread";
/** The cutoff date of the week after January 17: the date the menu email's charge line carries. */
const CHARGED = "2027-01-18";

let repo: InMemoryRepository;
let email: FakeEmail;
let product: ProductWithOptions;
let autumn: Menu;
let kinds: DishKind[];
let members = 0;

beforeEach(async () => {
  repo = new InMemoryRepository();
  email = new FakeEmail();
  product = repo.addProduct({
    name: "Supper Club",
    cap: 50,
    firstPickupDate: FIRST,
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [
      {
        name: "How many people",
        position: 1,
        options: [
          { name: "2 people", priceCents: 5000, position: 1 },
          { name: "3–4 people", priceCents: 8000, position: 2 },
        ],
      },
      {
        name: "Which menu",
        position: 2,
        menuTexts: true,
        options: [
          { name: "Standard", priceCents: 0, position: 1 },
          { name: "Vegan", priceCents: 0, position: 2 },
        ],
      },
    ],
  });
  kinds = await repo.listDishKinds();
  autumn = await repo.createMenu({ name: "Autumn harvest", dishes: AUTUMN_DISHES() });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function optionId(type: number, option: number): string {
  return product.optionTypes[type]?.options[option]?.id ?? "no such option";
}

/** Issue 321: a dish for the kind at `at` in kind order, with a swap for each later meal given, by the meal's place among the options. */
function dishAt(at: number, name: string, swaps: Record<number, string> = {}): { kindId: string; name: string; swaps: Record<string, string> } {
  return { kindId: kinds[at]?.id ?? `no kind ${at}`, name, swaps: Object.fromEntries(Object.entries(swaps).map(([meal, swap]) => [optionId(1, Number(meal)), swap])) };
}

/** Squash soup, swapped for Lentil soup for Vegan; Rye bread for both. */
const AUTUMN_DISHES = () => [dishAt(0, "Squash soup", { 1: "Lentil soup" }), dishAt(1, "Rye bread")];
/** Beef stew, swapped for Mushroom stew for Vegan. */
const WINTER_DISHES = () => [dishAt(0, "Beef stew", { 1: "Mushroom stew" })];

/** The picks at these positions: 2 people or 3–4, Standard or Vegan. */
const picks = (size = 0, menu = 0): Record<string, string> => ({
  [product.optionTypes[0]?.id ?? "no size type"]: optionId(0, size),
  [product.optionTypes[1]?.id ?? "no menu type"]: optionId(1, menu),
});

const run = (over: Partial<MenuRunDeps> = {}): Promise<MenuRunReport> =>
  runMenuRun({
    repo,
    email,
    now: RUN_AT,
    siteUrl: SITE_URL,
    accountWeeksUrl: ACCOUNT_WEEKS_URL,
    emailWeekday: THURSDAY,
    sessionSecret: SECRET,
    ...over,
  });

const at = (instant: string) => ({ now: new Date(instant) });

const assign = (week: string, menu: Menu | null = autumn) => repo.assignWeekMenu(product.id, week, menu?.id ?? null);

type Subscriber = { member: Member; subscriptionId: string };

/**
 * A member through Create Account, with an active subscription first paid for January 3 at `choices`; a moment after
 * the last, so the order between subscriptions is fixed.
 */
async function subscriber({ language = "en", choices = picks() }: { language?: Language; choices?: Record<string, string> } = {}): Promise<Subscriber> {
  await new Promise((resolve) => setTimeout(resolve, 2));
  const n = ++members;
  const saved = await repo.saveAccount({ email: `member-${n}@example.com`, firstName: `Member${n}`, lastName: "Lovelace", phone: "216-555-0100", language });
  const cents = priceOfChoices(product, choices);
  const signup = await repo.savePendingSignup({
    memberId: saved.id,
    productId: product.id,
    choices,
    firstChargeCents: cents,
    weeklyCents: cents,
    pickupDate: FIRST,
    consentText: "I agree to a weekly charge until I cancel.",
    consentAt: SIGNED_UP_AT,
  });
  expect(await repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${n}`, cents, SIGNED_UP_AT)).toBe("confirmed");
  const member = await repo.findMemberById(saved.id);
  if (!member) throw new Error("the member just saved is gone");
  return { member, subscriptionId: signup.subscriptionId };
}

/** A subscriber with a ledger row of `status` for the week. */
async function withRow(status: "paid" | "declined" | "pending" | "skipped", over: { language?: Language; choices?: Record<string, string>; week?: string } = {}): Promise<Subscriber> {
  const who = await subscriber(over);
  await repo.addLedgerRow(who.subscriptionId, over.week ?? WEEK, status, status === "skipped" ? 0 : 5000);
  return who;
}

let admins = 0;
const admin = async (language: Language = "en"): Promise<Member> => repo.createMember({ email: `admin-${++admins}@example.com`, role: "admin", language });

const sentTo = (member: Member): EmailMessage[] => email.sent.filter((message) => message.to === member.email);
const reminders = () => repo.events().filter((event) => event.kind === "menu_reminder_sent");

/** Of `parts`, those found in `text` one after another, each after the end of the last: equal to `parts` when all are there in that order. */
function inSequence(text: string, parts: readonly string[]): string[] {
  const found: string[] = [];
  let from = 0;
  for (const part of parts) {
    const index = text.indexOf(part, from);
    if (index < 0) break;
    found.push(part);
    from = index + part.length;
  }
  return found;
}

const titleOf = (week: PickupWeek, language: Language = "en") => weekTitle(createTranslator(language), week, language);
const ordinary = (weekOf: string) => pickupWeek(product, weekOf, null);

/**
 * The menu email `who` gets for `week`, a meal line for each of `meals` (each box's picks), in their language; with
 * `note`, the week's note block above the heading (issue 231), and with none, no block; `charged` is the date its charge
 * line carries, January 17's week after's cutoff date unless given (issue 309); `menus` is the email's menus value, the
 * autumn menu's unless given (issue 325).
 */
function menuEmailFor(who: Member, week: PickupWeek, meals: string[], note: string | null = null, charged: string = CHARGED, menus: string = AUTUMN_MENUS): EmailMessage {
  const t = createTranslator(who.language);
  return {
    to: who.email,
    memberId: who.id,
    ...renderEmail(
      "menuEmail",
      who.language,
      {
        heading: t("menu.heading", { week: titleOf(week, who.language) }),
        menus,
        meals: meals.map((picks) => t("email.menu.meal", { picks })).join("\n"),
        pickupLine: t("menu.pickup", { pickup: pickupWhereLine(t, week, who.language) }),
        date: formatPickupDate(charged, who.language),
        link: ACCOUNT_WEEKS_URL,
        offLink: menuEmailOffLink(SITE_URL, who.id, SECRET),
        note: noteBlock(note === null ? null : t("email.menu.note", { note }), "above"),
      },
      SITE_URL,
    ),
  };
}

/** The missing-note email `who` gets naming `weeks`, in their language (issue 231). */
function missingNoteFor(who: Member, weeks: PickupWeek[]): EmailMessage {
  return {
    to: who.email,
    memberId: who.id,
    ...renderEmail("missingNote", who.language, { weeks: weeks.map((week) => titleOf(week, who.language)).join(" · "), link: adminWeeksUrl() }, SITE_URL),
  };
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Issue 231: whether `message` is the `name` email in `language`, whatever values fill it — its subject and text are
 * that template's catalog words around its values — so an admin's missing-menu and missing-note emails are told apart
 * by the renderer rather than by typed words.
 */
function isTemplate(name: "missingMenu" | "missingNote", language: Language, message: EmailMessage): boolean {
  const HOLE = "\u0000";
  const shape = renderEmail(name, language, { weeks: HOLE, weekday: HOLE, link: HOLE }, SITE_URL);
  const matches = (rendered: string, actual: string) => new RegExp(`^${rendered.split(HOLE).map(escaped).join("[\\s\\S]*?")}$`).test(actual);
  return matches(shape.subject, message.subject) && matches(shape.text, message.text);
}

/** The missing-menu emails `who` got: the reminder this file's issue 141 tests are about, the note reminder's left out. */
const menuRemindersTo = (who: Member): EmailMessage[] => sentTo(who).filter((message) => isTemplate("missingMenu", who.language, message));
/** The missing-note emails `who` got (issue 231). */
const noteRemindersTo = (who: Member): EmailMessage[] => sentTo(who).filter((message) => isTemplate("missingNote", who.language, message));
const noteReminders = () => repo.events().filter((event) => event.kind === "note_reminder_sent");

/** Issue 231: a note on `weekOf`, its days ordinary and the week open. */
const noteOn = (weekOf: string, note: string) => repo.savePickupWeek(product.id, { weekOf, closedAt: null, note, firstDay: null, lastDay: null });

/** The missing-menu email `who` gets naming `weeks`, the email weekday being `weekdayOn`'s, in their language. */
function missingMenuFor(who: Member, weeks: PickupWeek[], weekdayOn: string): EmailMessage {
  return {
    to: who.email,
    memberId: who.id,
    ...renderEmail(
      "missingMenu",
      who.language,
      { weeks: weeks.map((week) => titleOf(week, who.language)).join(" · "), weekday: weekdayName(weekdayOn, who.language), link: adminWeeksUrl() },
      SITE_URL,
    ),
  };
}

/** Thursday and Tuesday: days whose weekday names the run's email weekday 4 and 2. */
const A_THURSDAY = "2027-01-14";
const A_TUESDAY = "2027-01-12";

describe("AC2 — menuEmailWeekday", () => {
  it.each([
    ["0", 0],
    ["3", 3],
    ["6", 6],
  ])("AC2: %j is weekday %i", (value, weekday) => {
    expect(menuEmailWeekday({ MENU_EMAIL_WEEKDAY: value })).toBe(weekday);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["7", "7"],
    ["-1", "-1"],
    ["03", "03"],
    [" 3", " 3"],
    ["3 ", "3 "],
    ["+3", "+3"],
    ["3.0", "3.0"],
    ["a word", "Thursday"],
  ])("AC2: %s throws", (_what, value) => {
    expect(() => menuEmailWeekday(value === undefined ? {} : { MENU_EMAIL_WEEKDAY: value })).toThrow();
  });
});

describe("AC3, AC7 — currentWeekMenu", () => {
  it("AC3: on Thursday January 14 the current week is January 17, with the menu on it, not yet sent", async () => {
    await assign(WEEK);
    expect(await currentWeekMenu(repo, product, RUN_AT)).toEqual({
      week: expect.objectContaining({ weekOf: WEEK, firstDay: WEEK, lastDay: "2027-01-18", closedAt: null }),
      menu: autumn,
      sentAt: null,
    });
  });

  it("AC3: on Monday January 11 the current week is still January 10: its last pickup day has not passed", async () => {
    expect((await currentWeekMenu(repo, product, new Date("2027-01-11T17:00:00.000Z")))?.week.weekOf).toBe("2027-01-10");
  });

  it("AC3: a current week moved to Monday and Tuesday is still current on its Tuesday, with its moved days", async () => {
    await repo.savePickupWeek(product.id, { weekOf: "2027-01-10", closedAt: null, note: null, firstDay: "2027-01-11", lastDay: "2027-01-12" });
    const current = await currentWeekMenu(repo, product, new Date("2027-01-12T17:00:00.000Z"));
    expect(current?.week).toMatchObject({ weekOf: "2027-01-10", firstDay: "2027-01-11", lastDay: "2027-01-12" });
  });

  it("AC3, AC7: a closed week is never the current one: with January 17 closed it is January 24, with January 24's menu", async () => {
    const winter = await repo.createMenu({ name: "Winter roots", dishes: WINTER_DISHES() });
    await assign(WEEK);
    await assign(NEXT, winter);
    await repo.closePickupWeek(product.id, WEEK, null, new Date("2027-01-12T15:00:00.000Z"));
    const current = await currentWeekMenu(repo, product, RUN_AT);
    expect(current?.week.weekOf).toBe(NEXT);
    expect(current?.menu).toEqual(winter);
  });

  it("AC3: a current week with no menu is given with menu null", async () => {
    expect(await currentWeekMenu(repo, product, RUN_AT)).toEqual({ week: expect.objectContaining({ weekOf: WEEK }), menu: null, sentAt: null });
  });

  it("AC3: once the week is stamped sent, sentAt is the stamp", async () => {
    await assign(WEEK);
    await repo.markWeekMenuSent(product.id, WEEK, RUN_AT);
    expect((await currentWeekMenu(repo, product, RUN_AT))?.sentAt).toEqual(RUN_AT);
  });

  it("AC3: with every listed week closed there is no current week: null", async () => {
    for (let i = 0; i < 12; i++) await repo.closePickupWeek(product.id, addDays(WEEK, 7 * i), null, RUN_AT);
    expect(await currentWeekMenu(repo, product, RUN_AT)).toBeNull();
  });
});

describe("AC3 — who gets the menu email", () => {
  it("AC3: a paid row and a declined row for the week each get one; a pending row, a skipped row, a preference off and no row get none; the report counts the sends", async () => {
    await assign(WEEK);
    const paid = await withRow("paid");
    const declined = await withRow("declined");
    await withRow("pending");
    await withRow("skipped");
    const off = await withRow("paid");
    await repo.setMenuEmails(off.member.id, false);
    await subscriber();

    const report = await run();

    expect(email.sent.map((message) => message.to).sort()).toEqual([paid.member.email, declined.member.email].sort());
    expect(report.menuEmail).toEqual({ weekOf: WEEK, sent: 2 });
  });

  it("AC3: then the week is stamped sent at the run's now", async () => {
    await assign(WEEK);
    await withRow("paid");
    await run();
    expect(await repo.findWeekMenu(product.id, WEEK)).toEqual({ menu: autumn, sentAt: RUN_AT });
  });

  it("AC3: a member holding two boxes for the week gets one email, with a meal line for each, in the order they joined", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    expect(await repo.cancelSubscription(ada.subscriptionId, RUN_AT)).toBe(true);
    const second = await repo.savePendingSignup({
      memberId: ada.member.id,
      productId: product.id,
      choices: picks(1, 1),
      firstChargeCents: 8000,
      weeklyCents: 8000,
      pickupDate: WEEK,
      consentText: "I agree to a weekly charge until I cancel.",
      consentAt: RUN_AT,
    });
    expect(await repo.confirmSignupRows(second.ledgerId, "PAYMENT_SECOND", 8000, RUN_AT)).toBe("confirmed");

    await run();

    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard", "3–4 people · Vegan"])]);
  });

  it("AC3: the meal line is the picks in effect for the week: switched from January 17, it is the new picks", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    expect(await repo.switchPicks(ada.subscriptionId, picks(1, 1), WEEK, 8000)).toBe("switched");
    await run();
    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["3–4 people · Vegan"])]);
  });

  it("AC3: switched only from January 24, the meal line is still the picks January 17 was made with", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    expect(await repo.switchPicks(ada.subscriptionId, picks(1, 1), NEXT, 8000)).toBe("switched");
    await run();
    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"])]);
  });

  it("AC3: with no current week at all, the report's week is null", async () => {
    for (let i = 0; i < 12; i++) await repo.closePickupWeek(product.id, addDays(WEEK, 7 * i), null, RUN_AT);
    expect((await run()).menuEmail).toEqual({ weekOf: null, sent: 0 });
  });
});

describe("AC4 — when the menu email goes out, and only once", () => {
  it("AC4: a week with no menu sends nothing and stamps nothing", async () => {
    await withRow("paid");
    expect((await run()).menuEmail).toEqual({ weekOf: WEEK, sent: 0 });
    expect(email.sent).toEqual([]);
    expect(await repo.findWeekMenu(product.id, WEEK)).toBeNull();
  });

  it("AC4: before its email day, Wednesday January 13, it sends nothing and stamps nothing", async () => {
    await assign(WEEK);
    await withRow("paid");
    expect((await run(at("2027-01-13T17:00:00.000Z"))).menuEmail).toEqual({ weekOf: WEEK, sent: 0 });
    expect(email.sent).toEqual([]);
    expect((await repo.findWeekMenu(product.id, WEEK))?.sentAt).toBeNull();
  });

  it("AC4: the day is Cleveland's: 23:30 on Wednesday the 13th there (already the 14th in UTC) sends nothing; midnight on the 14th sends", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run(at("2027-01-14T04:30:00.000Z"));
    expect(email.sent).toEqual([]);
    await run(at("2027-01-14T05:00:00.000Z"));
    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"])]);
  });

  it("AC4: after its email day, a week not yet stamped still goes out: a menu put on late is sent on Saturday the 16th", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    expect((await run(at("2027-01-16T17:00:00.000Z"))).menuEmail).toEqual({ weekOf: WEEK, sent: 1 });
    expect(sentTo(ada.member)).toHaveLength(1);
  });

  it("AC4: a second firing over the stamped week sends nothing", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    expect((await run(at("2027-01-15T15:00:00.000Z"))).menuEmail).toEqual({ weekOf: WEEK, sent: 0 });
    expect(sentTo(ada.member)).toHaveLength(1);
  });

  it("AC4: the stamp survives a change of menu on the week: nothing is sent again", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    const winter = await repo.createMenu({ name: "Winter roots", dishes: WINTER_DISHES() });
    await assign(WEEK, winter);
    await run(at("2027-01-15T15:00:00.000Z"));
    expect(sentTo(ada.member)).toHaveLength(1);
  });

  it("AC4: a menu taken off the week and put on again is emailed again", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    await assign(WEEK, null);
    await assign(WEEK);
    expect((await run(at("2027-01-15T15:00:00.000Z"))).menuEmail).toEqual({ weekOf: WEEK, sent: 1 });
    expect(sentTo(ada.member)).toHaveLength(2);
  });

  it("AC4: a member's failed send is logged with its errorFields and never its message, and stops neither the rest nor the stamp", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    const grace = await withRow("paid");
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    const send = email.send.bind(email);
    vi.spyOn(email, "send").mockImplementation(async (message) => (message.to === ada.member.email ? Promise.reject(failure) : send(message)));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect((await run()).menuEmail).toEqual({ weekOf: WEEK, sent: 1 });

    expect(email.sent.map((message) => message.to)).toEqual([grace.member.email]);
    expect(logged.mock.calls.flat()).toContainEqual(expect.objectContaining(errorFields(failure)));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
    expect((await repo.findWeekMenu(product.id, WEEK))?.sentAt).toEqual(RUN_AT);
  });
});

describe("AC5 — the menu email", () => {
  let WEEK_DAYS: PickupWeek;
  beforeEach(() => {
    WEEK_DAYS = ordinary(WEEK);
  });

  it("AC5: in English: the menu email for the week, each menu option's name and lines in position order, the meal, the week after's charge date, the Upcoming weeks link and the off link", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    expect(email.sent).toEqual([menuEmailFor(ada.member, WEEK_DAYS, ["2 people · Standard"])]);
  });

  it("AC5: the off link is /menu-emails/off under the site, naming the member and carrying a token signed with the session secret the run is given", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    const link = new RegExp(`(${SITE_URL}/menu-emails/off\\?\\S+)`).exec(email.sent[0]?.text ?? "")?.[1] ?? "http://no.link/";
    const url = new URL(link);
    expect(`${url.origin}${url.pathname}`).toBe(`${SITE_URL}/menu-emails/off`);
    expect(url.searchParams.get("m")).toBe(ada.member.id);
    expect(menuEmailTokenMatches(ada.member.id, url.searchParams.get("t") ?? "", SECRET)).toBe(true);
  });

  it("AC5: a moved week is named by its moved days, in the heading and the pickup line", async () => {
    const moved: PickupWeek = { weekOf: WEEK, firstDay: "2027-01-16", lastDay: "2027-01-17", moved: true };
    await repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: null, firstDay: moved.firstDay, lastDay: moved.lastDay });
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    expect(email.sent).toEqual([menuEmailFor(ada.member, moved, ["2 people · Standard"])]);
  });

  it("AC5: a member whose language is Spanish gets it in Spanish: the Spanish week, pickup line and date", async () => {
    await assign(WEEK);
    const ana = await withRow("paid", { language: "es" });
    await run();
    expect(sentTo(ana.member)).toEqual([menuEmailFor(ana.member, WEEK_DAYS, ["2 people · Standard"])]);
  });

  it("AC5: the menu's dishes go out as written, in every language: the Spanish email carries the same dishes", async () => {
    await assign(WEEK);
    const ana = await withRow("paid", { language: "es" });
    await run();
    const text = sentTo(ana.member)[0]?.text ?? "";
    expect(inSequence(text, ["Standard", "Squash soup", "Rye bread", "Vegan", "Lentil soup", "Rye bread"])).toEqual([
      "Standard",
      "Squash soup",
      "Rye bread",
      "Vegan",
      "Lentil soup",
      "Rye bread",
    ]);
  });
});

// Issue 325, AC5: the menu email heads each menu option's lines with its title, what mealTitle makes (src/menus.test.ts
// owns its form). Here the product's first menu option has a detail and the second none.
describe("AC5 (issue 325) — the menu email heads each menu option with its title", () => {
  const DETAIL = "Meat and fish";

  beforeEach(async () => {
    repo = new InMemoryRepository();
    email = new FakeEmail();
    product = repo.addProduct({
      name: "Supper Club",
      cap: 50,
      firstPickupDate: FIRST,
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [
        { name: "How many people", position: 1, options: [{ name: "2 people", priceCents: 5000, position: 1 }] },
        {
          name: "Which menu",
          position: 2,
          menuTexts: true,
          options: [
            { name: "Standard", priceCents: 0, position: 1, detail: DETAIL },
            { name: "Vegan", priceCents: 0, position: 2 },
          ],
        },
      ],
    });
    kinds = await repo.listDishKinds();
    autumn = await repo.createMenu({ name: "Autumn harvest", dishes: AUTUMN_DISHES() });
  });

  it("AC5: the member's email (menuEmail) heads each menu option's dishes with what mealTitle returns for it, in position order", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    const t = createTranslator("en");
    const [first, second] = menuOptions(product);
    const menus = [
      [first ? mealTitle(t, first) : "no first option", "Squash soup", "Rye bread"].join("\n"),
      [second ? mealTitle(t, second) : "no second option", "Lentil soup", "Rye bread"].join("\n"),
    ].join("\n\n");
    expect(email.sent).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"], null, CHARGED, menus)]);
  });
});

// Issue 321, AC6: the email's {menus} holds one block per meal, in position order: the meal's mealTitle on a line, then
// one line per kind with a dish, what mealDish gives that meal (src/menus.test.ts owns the rule); a blank line between
// blocks. Kind order is the repository's (src/adapters/menu-contract.ts): here one case of it, the dishes given out of order.
describe("AC6 (issue 321) — the menu email's dishes", () => {
  /** The {menus} value for `blocks`, each a meal's title and its dishes. */
  const menusOf = (blocks: string[][]) => blocks.map((block) => block.join("\n")).join("\n\n");
  const titles = () => {
    const t = createTranslator("en");
    return menuOptions(product).map((option) => mealTitle(t, option));
  };

  it("AC6 (issue 321): one block per meal, its title then a line per kind with a dish, in kind order; Vegan's line is its swap where it has one and the dish where not; a kind with no dish has no line", async () => {
    const harvest = await repo.createMenu({ name: "Harvest", dishes: [dishAt(4, "Potato soup", { 1: "Leek soup" }), dishAt(3, "Beet salad"), dishAt(0, "Squash soup", { 1: "Lentil soup" })] });
    await assign(WEEK, harvest);
    const ada = await withRow("paid");
    await run();
    const [standard = "no first meal", vegan = "no second meal"] = titles();
    const menus = menusOf([
      [standard, "Squash soup", "Beet salad", "Potato soup"],
      [vegan, "Lentil soup", "Beet salad", "Leek soup"],
    ]);
    expect(email.sent).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"], null, CHARGED, menus)]);
  });

  describe("AC9 (issue 321) — a kind and a meal added by SQL alone", () => {
    beforeEach(() => {
      repo = new InMemoryRepository();
      email = new FakeEmail();
      product = repo.addProduct({
        name: "Supper Club",
        cap: 50,
        firstPickupDate: FIRST,
        cutoffWeekday: 1,
        cutoffTime: "24:00:00",
        optionTypes: [
          { name: "How many people", position: 1, options: [{ name: "2 people", priceCents: 5000, position: 1 }] },
          {
            name: "Which menu",
            position: 2,
            menuTexts: true,
            options: [
              { name: "Standard", priceCents: 0, position: 1 },
              { name: "Vegan", priceCents: 0, position: 2 },
              { name: "Spicy", priceCents: 0, position: 3 },
            ],
          },
        ],
      });
    });

    it("AC9 (issue 321): a sixth kind is a line in its position in every block, and a third meal is a third block, with its own swap", async () => {
      repo.addDishKind({ name: "Dessert", position: 6 });
      kinds = await repo.listDishKinds();
      const menu = await repo.createMenu({ name: "Harvest", dishes: [dishAt(5, "Apple cake"), dishAt(0, "Squash soup", { 1: "Lentil soup", 2: "Chili soup" })] });
      await assign(WEEK, menu);
      const ada = await withRow("paid");
      await run();
      const [standard = "no first meal", vegan = "no second meal", spicy = "no third meal"] = titles();
      const menus = menusOf([
        [standard, "Squash soup", "Apple cake"],
        [vegan, "Lentil soup", "Apple cake"],
        [spicy, "Chili soup", "Apple cake"],
      ]);
      expect(email.sent).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"], null, CHARGED, menus)]);
    });
  });
});

describe("AC6 — the missing-menu email", () => {
  // The admins below hold no box, so every email one of them gets is a reminder. Issue 231: the note reminder emails
  // them too, so these read only their missing-menu emails (menuRemindersTo); the window is the fallback 14, no row set.

  it("AC6: on January 14, with January 17's menu set and January 24's not, every admin gets one email in English naming January 24, and a member none", async () => {
    await assign(WEEK);
    const lenny = await admin();
    const member = await repo.createMember({ email: "member@example.com" });

    const report = await run();

    expect(menuRemindersTo(lenny)).toEqual([missingMenuFor(lenny, [ordinary(NEXT)], A_THURSDAY)]);
    expect(sentTo(member)).toEqual([]);
    expect(report.reminder).toEqual({ weeks: [NEXT], sent: 1 });
  });

  it("AC6: {weekday} is the run's email weekday as a word: with weekday 2 it is Tuesday", async () => {
    await assign(WEEK);
    const lenny = await admin();
    await run({ emailWeekday: 2 });
    expect(menuRemindersTo(lenny)).toEqual([missingMenuFor(lenny, [ordinary(NEXT)], A_TUESDAY)]);
  });

  it("AC6: an admin whose language is Spanish gets it in Spanish: the Spanish week and weekday, and the Weeks link", async () => {
    await assign(WEEK);
    const michael = await admin("es");
    await run();
    expect(menuRemindersTo(michael)).toEqual([missingMenuFor(michael, [ordinary(NEXT)], A_THURSDAY)]);
  });

  it("AC6: an admin who turned the menu email off still gets it", async () => {
    await assign(WEEK);
    const lenny = await admin();
    await repo.setMenuEmails(lenny.id, false);
    await run();
    expect(menuRemindersTo(lenny)).toHaveLength(1);
  });

  it("AC6: several weeks are one email, each week's title joined with ' · ', and the event carries them ascending", async () => {
    const lenny = await admin();
    await run(at("2027-01-16T17:00:00.000Z"));
    expect(menuRemindersTo(lenny)).toEqual([missingMenuFor(lenny, [ordinary(WEEK), ordinary(NEXT)], A_THURSDAY)]);
    expect(reminders()).toEqual([expect.objectContaining({ kind: "menu_reminder_sent", memberId: lenny.id, detail: { weeks: [WEEK, NEXT], date: "2027-01-16" } })]);
  });

  it("AC6: one menu_reminder_sent event per admin the email reached, on that admin's member id, with the weeks and the run's Cleveland date", async () => {
    await assign(WEEK);
    const lenny = await admin();
    const michael = await admin("es");
    await run();
    expect(reminders()).toEqual([
      expect.objectContaining({ kind: "menu_reminder_sent", memberId: lenny.id, detail: { weeks: [NEXT], date: "2027-01-14" } }),
      expect.objectContaining({ kind: "menu_reminder_sent", memberId: michael.id, detail: { weeks: [NEXT], date: "2027-01-14" } }),
    ]);
  });

  it("AC6: a second firing the same Cleveland day sends nothing, records nothing, and still lists the weeks: 23:30 on the 14th there is already the 15th in UTC", async () => {
    await assign(WEEK);
    const lenny = await admin();
    await run();
    expect((await run(at("2027-01-15T04:30:00.000Z"))).reminder).toEqual({ weeks: [NEXT], sent: 0 });
    expect(menuRemindersTo(lenny)).toHaveLength(1);
    expect(reminders()).toHaveLength(1);
  });

  it("AC6: a new day sends again while the week still has no menu, and records that day", async () => {
    await assign(WEEK);
    const lenny = await admin();
    await run();
    expect((await run(at("2027-01-15T15:00:00.000Z"))).reminder).toEqual({ weeks: [NEXT], sent: 1 });
    expect(menuRemindersTo(lenny)).toHaveLength(2);
    expect(reminders().map((event) => ("memberId" in event ? event.detail?.date : null))).toEqual(["2027-01-14", "2027-01-15"]);
  });

  it("AC6: once every week in the next 14 days has a menu, no admin email goes out and no week is listed", async () => {
    await assign(WEEK);
    await assign(NEXT);
    const lenny = await admin();
    expect((await run()).reminder).toEqual({ weeks: [], sent: 0 });
    expect(menuRemindersTo(lenny)).toEqual([]);
    expect(reminders()).toEqual([]);
  });

  it("AC6: an admin's failed send is logged with its errorFields, records no event for that admin, and never stops the others", async () => {
    await assign(WEEK);
    const lenny = await admin();
    const michael = await admin();
    const failure = new EmailSendError("Resend", 503, "the provider's whole reply, with an address in it");
    const send = email.send.bind(email);
    vi.spyOn(email, "send").mockImplementation(async (message) => (message.to === lenny.email ? Promise.reject(failure) : send(message)));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect((await run()).reminder).toEqual({ weeks: [NEXT], sent: 1 });

    expect(menuRemindersTo(michael)).toHaveLength(1);
    expect(reminders().map((event) => ("memberId" in event ? event.memberId : null))).toEqual([michael.id]);
    expect(logged.mock.calls.flat()).toContainEqual(expect.objectContaining(errorFields(failure)));
    expect(inspect(logged.mock.calls, { depth: 5 })).not.toContain("the provider's whole reply");
  });

  describe("AC6 — which weeks count: open, first pickup day from today to today + 14", () => {
    it("AC6: on Saturday January 16, January 17 and 24 count, and January 31, fifteen days on, does not", async () => {
      expect((await run(at("2027-01-16T17:00:00.000Z"))).reminder.weeks).toEqual([WEEK, NEXT]);
    });

    it("AC6: on Sunday January 17, the week picked up today counts, and January 31, day 14, counts", async () => {
      expect((await run(at("2027-01-17T17:00:00.000Z"))).reminder.weeks).toEqual([WEEK, NEXT, LATER]);
    });

    it("AC6: on Monday January 18, January 17's first pickup day has passed, so it does not count though the week is still current", async () => {
      expect((await run(at("2027-01-18T17:00:00.000Z"))).reminder.weeks).toEqual([NEXT, LATER]);
    });

    it("AC6: a closed week does not count", async () => {
      await repo.closePickupWeek(product.id, NEXT, null, new Date("2027-01-15T15:00:00.000Z"));
      expect((await run(at("2027-01-16T17:00:00.000Z"))).reminder.weeks).toEqual([WEEK]);
    });

    it("AC6: a moved week counts by its moved first day: January 31 moved to Saturday the 30th is day 14 on the 16th", async () => {
      await repo.savePickupWeek(product.id, { weekOf: LATER, closedAt: null, note: null, firstDay: "2027-01-30", lastDay: "2027-01-31" });
      expect((await run(at("2027-01-16T17:00:00.000Z"))).reminder.weeks).toEqual([WEEK, NEXT, LATER]);
    });
  });
});

// Issue 231: the week's note in the menu email, the missing-note reminder, and the two reminders' day counts read from
// settings rows. The block's words and placement are noteBlock's (src/email-templates.test.ts); the parse of a setting is
// wholeNumberSetting's (src/settings.test.ts), each reminder read here once through a seeded row; the window's edges and
// the shared send's cases (once a day, a failed send logged, no event for a failed admin) are the missing-menu
// reminder's tests above, the two reminders' weeks and sends having one home.
describe("AC5 (issue 231) — the note in the menu email", () => {
  const NOTE = "Bring a cooler bag this week";

  it("AC5 (issue 231): with a note on the current week, every menu email carries it, in its note block", async () => {
    await assign(WEEK);
    await noteOn(WEEK, NOTE);
    const ada = await withRow("paid");
    const grace = await withRow("declined");

    expect((await run()).menuEmail).toEqual({ weekOf: WEEK, sent: 2 });

    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"], NOTE)]);
    expect(sentTo(grace.member)).toEqual([menuEmailFor(grace.member, ordinary(WEEK), ["2 people · Standard"], NOTE)]);
    for (const message of email.sent) expect(message.text).toContain(NOTE);
  });

  it("AC5 (issue 231): with no note on the current week, no menu email carries one: January 24's note is not January 17's", async () => {
    await assign(WEEK);
    await noteOn(NEXT, NOTE);
    const ada = await withRow("paid");
    await run();
    expect(sentTo(ada.member)).toEqual([menuEmailFor(ada.member, ordinary(WEEK), ["2 people · Standard"])]);
  });
});

describe("AC8 (issue 231) — the missing-note email", () => {
  // On Thursday January 14 the fallback window of 3 days runs to Sunday the 17th: January 17 is in it, January 24 is not.
  // No week here has a menu, so the missing-menu reminder fires first and records its own event that day.

  it("AC8 (issue 231): January 17 open with no note: every admin gets one missing-note email in their language naming it, with the Weeks link; a member none; the report lists it, and not January 24", async () => {
    const lenny = await admin();
    const michael = await admin("es");
    const member = await repo.createMember({ email: "member@example.com" });

    const report = await run();

    expect(noteRemindersTo(lenny)).toEqual([missingNoteFor(lenny, [ordinary(WEEK)])]);
    expect(noteRemindersTo(michael)).toEqual([missingNoteFor(michael, [ordinary(WEEK)])]);
    for (const who of [lenny, michael]) {
      const text = noteRemindersTo(who)[0]?.text ?? "";
      expect(text).toContain(adminWeeksUrl());
      expect(`${noteRemindersTo(who)[0]?.subject ?? ""}\n${text}`).toContain(titleOf(ordinary(WEEK), who.language));
    }
    expect(sentTo(member)).toEqual([]);
    expect(report.noteReminder).toEqual({ weeks: [WEEK], sent: 2 });
  });

  it("AC8 (issue 231): one note_reminder_sent event per admin reached, on that admin's member id, with the weeks and the run's Cleveland date", async () => {
    const lenny = await admin();
    const michael = await admin("es");
    await run();
    expect(noteReminders()).toEqual([
      expect.objectContaining({ kind: "note_reminder_sent", memberId: lenny.id, detail: { weeks: [WEEK], date: "2027-01-14" } }),
      expect.objectContaining({ kind: "note_reminder_sent", memberId: michael.id, detail: { weeks: [WEEK], date: "2027-01-14" } }),
    ]);
  });

  it("AC8 (issue 231): a second firing the same Cleveland day sends none and records none, and still lists the week", async () => {
    const lenny = await admin();
    await run();
    expect((await run(at("2027-01-15T04:30:00.000Z"))).noteReminder).toEqual({ weeks: [WEEK], sent: 0 });
    expect(noteRemindersTo(lenny)).toHaveLength(1);
    expect(noteReminders()).toHaveLength(1);
  });

  it("AC8 (issue 231): a week with a note counts for nothing: January 17 noted, no week is listed and no admin gets one", async () => {
    await noteOn(WEEK, "Bring a cooler bag this week");
    const lenny = await admin();
    expect((await run()).noteReminder).toEqual({ weeks: [], sent: 0 });
    expect(noteRemindersTo(lenny)).toEqual([]);
    expect(noteReminders()).toEqual([]);
  });

  it("AC8 (issue 231): a closed week counts for nothing: January 17 closed, no week is listed and no admin gets one", async () => {
    await repo.closePickupWeek(product.id, WEEK, null, new Date("2027-01-12T15:00:00.000Z"));
    const lenny = await admin();
    expect((await run()).noteReminder).toEqual({ weeks: [], sent: 0 });
    expect(noteRemindersTo(lenny)).toEqual([]);
  });
});

describe("AC9 (issue 231) — the reminders' day counts are settings rows", () => {
  it("AC9 (issue 231): the missing-menu reminder reads missing_menu_days: at 7, on January 16 January 17 counts and January 24, eight days on, does not", async () => {
    repo.setSetting("missing_menu_days", "7");
    expect((await run(at("2027-01-16T17:00:00.000Z"))).reminder.weeks).toEqual([WEEK]);
  });

  it("AC9 (issue 231): the missing-note reminder reads missing_note_days: at 10, on January 14 January 17 and January 24 both count", async () => {
    repo.setSetting("missing_note_days", "10");
    expect((await run()).noteReminder?.weeks).toEqual([WEEK, NEXT]);
  });

  it("AC9 (issue 231): MISSING_MENU_DAYS is gone from the menu run's exports", () => {
    expect(Object.keys(menuRunModule)).not.toContain("MISSING_MENU_DAYS");
  });
});

// Issue 309 (DEC-066): the menu email goes to the week whose cutoff last passed, while it is listed, open and its pickup
// is not over; the public page keeps currentWeekMenu's week. With no week moved, every firing is AC3 to AC5's above.
describe("AC6–AC8, AC10 (issue 309) — the menu email's week is the one just charged", () => {
  /** Thursday January 21, 15:00 in Cleveland: January 24's email day. Its cutoff, the end of the 18th, has passed; January 31's has not. */
  const JAN_21 = new Date("2027-01-21T20:00:00.000Z");
  /** When January 17's menu went out: its own email day. */
  const WEEK_SENT_AT = RUN_AT;
  /** The charge line's date in January 24's menu email: January 31's cutoff date. */
  const NEXT_CHARGED = "2027-01-25";

  const move = (weekOf: string, firstDay: string, lastDay: string) => repo.savePickupWeek(product.id, { weekOf, closedAt: null, note: null, firstDay, lastDay });

  /**
   * AC6's state: January 17 moved to Thursday the 21st and Friday the 22nd, its winter menu stamped sent; January 24
   * holding the autumn menu, not yet sent; a member with a paid row for January 24.
   */
  async function lateMove(): Promise<{ who: Subscriber; winter: Menu }> {
    const winter = await repo.createMenu({ name: "Winter roots", dishes: WINTER_DISHES() });
    await move(WEEK, "2027-01-21", "2027-01-22");
    await assign(WEEK, winter);
    await repo.markWeekMenuSent(product.id, WEEK, WEEK_SENT_AT);
    await assign(NEXT);
    return { who: await withRow("paid", { week: NEXT }), winter };
  }

  it("AC6 (issue 309): with January 17 still being picked up, January 24's menu email goes out on its day: one email, January 24 stamped, January 17's stamp unchanged", async () => {
    const { who, winter } = await lateMove();

    const report = await run({ now: JAN_21 });

    expect(sentTo(who.member)).toEqual([menuEmailFor(who.member, ordinary(NEXT), ["2 people · Standard"], null, NEXT_CHARGED)]);
    expect(report.menuEmail).toEqual({ weekOf: NEXT, sent: 1 });
    expect(await repo.findWeekMenu(product.id, NEXT)).toEqual({ menu: autumn, sentAt: JAN_21 });
    expect(await repo.findWeekMenu(product.id, WEEK)).toEqual({ menu: winter, sentAt: WEEK_SENT_AT });
  });

  it("AC7 (issue 309): a week whose moved pickup is already over gets no menu email: nothing sent, nothing stamped, the week null", async () => {
    await move(NEXT, "2027-01-19", "2027-01-20");
    await assign(NEXT);
    await withRow("paid", { week: NEXT });

    expect((await run({ now: JAN_21 })).menuEmail).toEqual({ weekOf: null, sent: 0 });
    expect(email.sent).toEqual([]);
    expect((await repo.findWeekMenu(product.id, NEXT))?.sentAt).toBeNull();
  });

  it("AC7 (issue 309): the same while January 17, moved to the 21st and 22nd, keeps January 24 among the listed weeks", async () => {
    await move(WEEK, "2027-01-21", "2027-01-22");
    await move(NEXT, "2027-01-19", "2027-01-20");
    await assign(NEXT);
    await withRow("paid", { week: NEXT });

    expect((await run({ now: JAN_21 })).menuEmail).toEqual({ weekOf: null, sent: 0 });
    expect(email.sent).toEqual([]);
    expect((await repo.findWeekMenu(product.id, NEXT))?.sentAt).toBeNull();
  });

  it("AC8 (issue 309): a closed week gets no menu email, and the run does not reach ahead: with January 17 closed, January 24 is neither emailed nor stamped, and the week is null", async () => {
    await assign(NEXT);
    await withRow("paid", { week: NEXT });
    await repo.closePickupWeek(product.id, WEEK, null, new Date("2027-01-12T15:00:00.000Z"));

    expect((await run()).menuEmail).toEqual({ weekOf: null, sent: 0 });
    expect(email.sent).toEqual([]);
    expect((await repo.findWeekMenu(product.id, NEXT))?.sentAt).toBeNull();
  });

  it("AC8 (issue 309): before the product's first cutoff has passed, the report's week is null", async () => {
    expect((await run(at("2026-12-20T17:00:00.000Z"))).menuEmail.weekOf).toBeNull();
  });

  it("AC10 (issue 309): the public page still shows the week being picked up: January 17 with its moved days on the 21st, January 24 on the 23rd", async () => {
    await lateMove();
    await repo.markWeekMenuSent(product.id, NEXT, JAN_21);

    expect((await currentWeekMenu(repo, product, JAN_21))?.week).toMatchObject({ weekOf: WEEK, firstDay: "2027-01-21", lastDay: "2027-01-22" });
    expect((await currentWeekMenu(repo, product, new Date("2027-01-23T17:00:00.000Z")))?.week.weekOf).toBe(NEXT);
  });
});

// Issue 186, AC2: the run's inputs carry no menuUrl. A type assertion, so it bites under `npm run typecheck`
// (tsconfig.core.json includes src), not under `vitest run`, where expectTypeOf does nothing.
// Issue 341: each email the run sends names its recipient's member row and its template; an admin's reminders name the
// admin. Through the recording email getEmail() returns, the reminders' own events and their once-a-day guard stand.
describe("AC2, AC3 (issue 341) — the run's emails name their member and template", () => {
  /** Whom a message is for and which email it is. */
  const tagOf = ({ memberId, template }: EmailMessage) => ({ memberId, template });

  it("AC2 (issue 341): a member's menu email carries the member's id and menuEmail", async () => {
    await assign(WEEK);
    const ada = await withRow("paid");
    await run();
    expect(sentTo(ada.member).map(tagOf)).toEqual([{ memberId: ada.member.id, template: "menuEmail" }]);
  });

  it("AC2 (issue 341): an admin's missing-menu email carries the admin's member id and missingMenu", async () => {
    await assign(WEEK);
    const lenny = await admin();
    await run();
    expect(menuRemindersTo(lenny).map(tagOf)).toEqual([{ memberId: lenny.id, template: "missingMenu" }]);
  });

  it("AC2 (issue 341): an admin's missing-note email carries the admin's member id and missingNote", async () => {
    const lenny = await admin();
    await run();
    expect(noteRemindersTo(lenny).map(tagOf)).toEqual([{ memberId: lenny.id, template: "missingNote" }]);
  });

  it("AC3 (issue 341): through the recording email, each reminder still records its own event for the admin, and a second firing that Cleveland day sends neither again", async () => {
    await assign(WEEK);
    const lenny = await admin();
    const recording = recordingEmail(email, () => repo);

    const first = await run({ email: recording });
    expect([first.reminder.sent, first.noteReminder.sent]).toEqual([1, 1]);
    expect(reminders()).toEqual([expect.objectContaining({ kind: "menu_reminder_sent", memberId: lenny.id, detail: { weeks: [NEXT], date: "2027-01-14" } })]);
    expect(noteReminders()).toEqual([expect.objectContaining({ kind: "note_reminder_sent", memberId: lenny.id, detail: { weeks: [WEEK], date: "2027-01-14" } })]);

    const second = await run({ email: recording, ...at("2027-01-15T04:30:00.000Z") });
    expect([second.reminder.sent, second.noteReminder.sent]).toEqual([0, 0]);
    expect(reminders()).toHaveLength(1);
    expect(noteReminders()).toHaveLength(1);
  });
});

describe("Issue 186, AC2 — MenuRunDeps", () => {
  it("AC2 (issue 186): MenuRunDeps has no menuUrl field, so a caller passing one fails typecheck", () => {
    expectTypeOf<MenuRunDeps>().not.toHaveProperty("menuUrl");
  });
});

// Issue 283, AC8: the Supper Club picked up on Tuesday only, from Tuesday, January 5. Its first week is the week of
// Sunday, January 3, before its first pickup date, and that week is closed.
describe("AC8 (issue 283) — the run reads a product's weeks from its first week", () => {
  beforeEach(async () => {
    repo = new InMemoryRepository();
    product = repo.addProduct({ name: "Supper Club", cap: 50, firstPickupDate: "2027-01-05", cutoffWeekday: 1, cutoffTime: "24:00:00", pickupFirstOffset: 2, pickupLastOffset: 2, optionTypes: [] });
    await repo.closePickupWeek(product.id, FIRST, null, new Date("2026-12-15T15:00:00.000Z"));
  });

  it("AC8: the closed first week is never the current one: long before, the current week is January 10", async () => {
    expect((await currentWeekMenu(repo, product, new Date("2026-12-20T17:00:00.000Z")))?.week.weekOf).toBe("2027-01-10");
  });

  it("AC8: the closed first week gets no missing-menu reminder: on Saturday January 2, only January 10 counts", async () => {
    expect((await run(at("2027-01-02T17:00:00.000Z"))).reminder.weeks).toEqual(["2027-01-10"]);
  });

  // Issue 385: the menu email's week (issue 309) reads the changed weeks from the first week too, not from the first pickup day.
  it("AC8 (issue 385): the closed first week gets no menu email: on Friday January 1, after its cutoff, the menu email's week is null", async () => {
    expect((await run(at("2027-01-01T17:00:00.000Z"))).menuEmail).toEqual({ weekOf: null, sent: 0 });
  });
});

// Issue 291, AC13: the admins' alerts link to the Supper Club's Weeks under its product, a link the run builds from the
// product it loads; its callers pass none. Which emails go and in which words is AC6's and issue 231's above.
describe("AC13 (issue 291) — the alerts' Weeks link", () => {
  it("AC13: with January 17 holding no menu and no note, the missing-menu and missing-note emails each link to <site>/admin/products/<Supper Club id>/weeks", async () => {
    const lenny = await admin();
    await run();
    expect(menuRemindersTo(lenny).map((message) => message.text.includes(adminWeeksUrl()))).toEqual([true]);
    expect(noteRemindersTo(lenny).map((message) => message.text.includes(adminWeeksUrl()))).toEqual([true]);
  });

  // A type assertion, so it bites under `npm run typecheck`, not under `vitest run`; the test above is its partner there.
  it("AC13: MenuRunDeps has no adminWeeksUrl field, so a caller passing one fails typecheck", () => {
    expectTypeOf<MenuRunDeps>().not.toHaveProperty("adminWeeksUrl");
  });
});
