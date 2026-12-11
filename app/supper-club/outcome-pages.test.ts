// Issue 56, AC5 and AC13: /supper-club/done, and the already card a member with a subscription sees in place on
// /supper-club (issue 267, AC9 and AC11, where /supper-club/already was), each `await Page()` rendered through
// react-dom/server with `next/headers` faked and the composition root handing out an InMemoryRepository.
// A width's effect is measured in e2e/supper-club.spec.ts; these hold what each page says and who reaches it.
// The words are read from the catalog; the member's own data (their choices, the amounts, the date) is typed.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { createTranslator } from "@core/i18n.js";
import { en } from "@core/messages/en.js";
import type { Member } from "@core/members.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPickupDate, pickupWhereLine } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { EMPLOYEE_DISCOUNT_PERCENT_KEY } from "@core/settings.js";
import { signSession } from "@core/sign-in/session.js";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Shell } from "../../components/ui/shell";
import { emptyRequest } from "../next-headers-fake";
import { ACCOUNT_PATH, ACCOUNT_WEEKS_PATH } from "../paths";
import { findAll, inOrder, redirectOf, screenMarkup, textsOf } from "../screen-test-helpers";
import SupperClubDone from "./done/page";
import SupperClub from "./page";
import { FARM_SITE_URL, SUPPER_CLUB_DONE_PATH, SUPPER_CLUB_FROM_PAY, SUPPER_CLUB_PATH } from "./paths";
import { SignupBox } from "./signup-box";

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
vi.mock("next/navigation", async () => ({ redirect: (await import("../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../services", () => ({
  getRepository: () => services.repo,
  getSessionSecret: () => services.secret,
  isProduction: () => process.env.NODE_ENV === "production",
  getFarmContactEmail: () => undefined,
}));

const NOW = new Date("2026-11-06T15:00:00.000Z");
const EMAIL = "ada@example.com";
const t = createTranslator("en");

let product: ProductWithOptions;

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = services.repo.addProduct({
    name: "Supper Club",
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [
      {
        name: "How many people?",
        position: 1,
        options: [
          { name: "3–4 people", priceCents: 8000, position: 1 },
          { name: "2 people", priceCents: 5000, position: 2 },
        ],
      },
      {
        name: "Which menu?",
        position: 2,
        options: [
          { name: "Standard", priceCents: 0, position: 1 },
          { name: "Vegan", priceCents: 0, position: 2 },
        ],
      },
    ],
  });
});

/** A member, signed in by cookie; `firstName` null is one who never went through Create Account. */
const signIn = async (firstName: string | null = "Ada"): Promise<Member> => {
  const member =
    firstName === null
      ? await services.repo.createMember({ email: EMAIL })
      : await services.repo.saveAccount({ email: EMAIL, firstName, lastName: "Lovelace", phone: "216-555-0100", language: "en" });
  await services.repo.confirmMemberEmail(member.id, NOW);
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
  return member;
};

const save = (member: Member, amounts: { firstChargeCents: number; weeklyCents: number } = { firstChargeCents: 8000, weeklyCents: 8000 }) => {
  const [sizes, menus] = product.optionTypes;
  return services.repo.savePendingSignup({
    memberId: member.id,
    productId: product.id,
    choices: { [sizes?.id ?? ""]: sizes?.options[0]?.id ?? "", [menus?.id ?? ""]: menus?.options[1]?.id ?? "" },
    ...amounts,
    pickupDate: "2027-01-03",
    consentText: "I agree.",
    consentAt: NOW,
  });
};

const subscribe = async (member: Member, amounts?: { firstChargeCents: number; weeklyCents: number }) => {
  const { ledgerId, amountCents } = await save(member, amounts);
  await services.repo.confirmSignupRows(ledgerId, "PAYMENT_1", amountCents, NOW);
};

/** The `Button` a page gives to `label`, found by its words. */
const buttonLabelled = (element: Parameters<typeof findAll>[0], label: string) =>
  findAll(element, Button).find((button) => button.props.children === label);

describe("the paths", () => {
  it("AC13: the confirmation is at /supper-club/done", () => {
    expect(SUPPER_CLUB_DONE_PATH).toBe("/supper-club/done");
  });
});

describe.each([["/supper-club/done", SupperClubDone]] as const)("who reaches %s", (path, Page) => {
  it(`AC13: a signed-out visitor on ${path} goes to /supper-club`, async () => {
    expect(await redirectOf(Page())).toBe(SUPPER_CLUB_PATH);
  });

  it(`AC13: a member with no subscription on ${path} goes to /supper-club`, async () => {
    await signIn();
    expect(await redirectOf(Page())).toBe(SUPPER_CLUB_PATH);
  });

  it(`AC13: a member with only a pending row on ${path} goes to /supper-club`, async () => {
    await save(await signIn());
    expect(await redirectOf(Page())).toBe(SUPPER_CLUB_PATH);
  });

  it(`AC5, AC13: a member whose only box is for another product on ${path} goes to /supper-club`, async () => {
    const member = await signIn();
    const crate = services.repo.addProduct({ ...product, name: "Crate" });
    const { ledgerId, amountCents } = await services.repo.savePendingSignup({
      memberId: member.id,
      productId: crate.id,
      choices: Object.fromEntries(crate.optionTypes.map((type) => [type.id, type.options[0]?.id ?? ""])),
      firstChargeCents: 8000,
      weeklyCents: 8000,
      pickupDate: "2027-01-03",
      consentText: "I agree.",
      consentAt: NOW,
    });
    await services.repo.confirmSignupRows(ledgerId, "PAYMENT_1", amountCents, NOW);
    expect(await redirectOf(Page())).toBe(SUPPER_CLUB_PATH);
  });
});

/**
 * /supper-club, drawn in place, signed in or out (issue 267, AC9): a redirect fails the test on where it went, since the page
 * answers every visitor in place.
 */
const supperClubPage = async (query: { from?: string | string[] } = {}) => {
  try {
    return await SupperClub({ searchParams: Promise.resolve(query) });
  } catch (e) {
    const to = (e as { redirectTo?: unknown } | null)?.redirectTo;
    if (typeof to === "string") expect.fail(`/supper-club redirected to ${to}`);
    throw e;
  }
};
/** Whether /supper-club draws the already card, read by its title's catalog line. */
const showsAlreadyCard = async () => textsOf(renderToStaticMarkup(await supperClubPage())).includes(t("supperClub.already.title"));

// Issue 267, AC9: where "who reaches /supper-club/already" was. Only a member with an active subscription sees the card.
describe("AC9 (issue 267) — who sees the already card on /supper-club", () => {
  it("AC9: a signed-out visitor does not", async () => {
    expect(await showsAlreadyCard()).toBe(false);
  });

  it("AC9: a member with no subscription does not", async () => {
    await signIn();
    expect(await showsAlreadyCard()).toBe(false);
  });

  it("AC9: a member with only a pending row does not", async () => {
    await save(await signIn());
    expect(await showsAlreadyCard()).toBe(false);
  });

  it("AC9: a member whose only box is for another product does not", async () => {
    const member = await signIn();
    const crate = services.repo.addProduct({ ...product, name: "Crate" });
    const { ledgerId, amountCents } = await services.repo.savePendingSignup({
      memberId: member.id,
      productId: crate.id,
      choices: Object.fromEntries(crate.optionTypes.map((type) => [type.id, type.options[0]?.id ?? ""])),
      firstChargeCents: 8000,
      weeklyCents: 8000,
      pickupDate: "2027-01-03",
      consentText: "I agree.",
      consentAt: NOW,
    });
    await services.repo.confirmSignupRows(ledgerId, "PAYMENT_1", amountCents, NOW);
    expect(await showsAlreadyCard()).toBe(false);
  });
});

describe("AC13 — the confirmation", () => {
  const render = async () => {
    const element = await SupperClubDone();
    return { element, html: renderToStaticMarkup(element) };
  };

  /** The confirmation's own markup: JoinPage's last section, the pane (join-page.tsx), without the header or the left column. */
  const doneHtml = (element: ReactNode) => renderToStaticMarkup(findAll(element, "section").at(-1) ?? null);
  const doneTexts = (element: ReactNode) => textsOf(doneHtml(element));

  /** Of `values`, those found in the texts one after another, each after the last: the values in the order shown. */
  const inSequence = (texts: readonly string[], values: readonly string[]) => {
    const text = texts.join("\n");
    let from = 0;
    return values.filter((value) => {
      const at = text.indexOf(value, from);
      if (at < 0) return false;
      from = at + value.length;
      return true;
    });
  };

  it("AC13: it shows the title, thanks, subscription box, next steps and both buttons, in that order", async () => {
    await subscribe(await signIn());
    const { element } = await render();
    const wanted = [EMAIL, "3–4 people", "Vegan", formatUsdWhole(8000), formatUsdWhole(8000), formatPickupDate("2027-01-03", "en"), formatUsdWhole(8000)];
    expect(inSequence(doneTexts(element), wanted)).toEqual(wanted);
    // A member with a first name is thanked by it: the other of the two thank-you lines.
    const thanks = t("supperClub.done.thanks", { firstName: "Ada", email: EMAIL });
    expect(doneTexts(element)).toContain(thanks);
    // By place in the markup: the title, the thanks, the box, then the account button and the farm-site button.
    const markup = screenMarkup(doneHtml(element));
    const places = [markup.indexOf("<h1"), markup.indexOf(thanks), markup.indexOf("3–4 people"), markup.indexOf(`href="${ACCOUNT_PATH}"`), markup.indexOf(`href="${FARM_SITE_URL}"`)];
    expect(places.every((at) => at > -1)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("AC13: Paid today is the first charge, and Then the weekly price", async () => {
    await subscribe(await signIn(), { firstChargeCents: 7000, weeklyCents: 8000 });
    const wanted = [formatUsdWhole(7000), formatUsdWhole(8000)];
    expect(inSequence(doneTexts((await render()).element), wanted)).toEqual(wanted);
  });

  it("AC13: the Done mark comes before the title", async () => {
    await subscribe(await signIn());
    const markup = screenMarkup(doneHtml((await render()).element));
    const mark = markup.indexOf('role="img"');
    expect(mark).toBeGreaterThan(-1);
    expect(mark).toBeLessThan(markup.indexOf("<h1"));
  });

  it('AC13: a member with no first name gets "Thank you. We emailed…"', async () => {
    await subscribe(await signIn(null));
    expect(doneTexts((await render()).element)).toContain(t("supperClub.done.thanksNoName", { email: EMAIL }));
  });

  it("AC13: the design's bracketed placeholders are left out, not printed", async () => {
    await subscribe(await signIn());
    // The confirmation alone, so the left column's own "[PICKUP HOURS]" stays out of it.
    const texts = doneTexts((await render()).element);
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.join(" ")).not.toContain("[");
  });

  it('AC13: "Go to your account" is primary and goes to ACCOUNT_PATH', async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(buttonLabelled(element, en["supperClub.done.account"])?.props).toMatchObject({ kind: "primary", href: ACCOUNT_PATH });
  });

  it('AC13: "Back to ohiocityfarm.com" is quiet and goes to the farm site', async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(buttonLabelled(element, en["supperClub.done.back"])?.props).toMatchObject({ kind: "quiet", href: FARM_SITE_URL });
  });

  it("AC13, AC17 (issue 57): the subscription box and next steps appear once each, not once per width", async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(findAll(element, SignupBox)).toHaveLength(1);
  });

  it("AC13: it stands on JoinPage's pane shell", async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(findAll(element, Shell).map((shell) => shell.props.width)).toEqual(["pane"]);
  });

  // Issue 133: the moved lines' words are src/pickup-week.test.ts's; this holds that the box uses them, in their places.
  it("AC4 (issue 133): a week moved after signup to Saturday and Sunday: First pickup is Saturday, January 2, and the line after names the moved days", async () => {
    await subscribe(await signIn());
    const week = { weekOf: "2027-01-03", firstDay: "2027-01-02", lastDay: "2027-01-03" };
    await services.repo.savePickupWeek(product.id, { ...week, closedAt: null, note: "Moved" });
    const texts = doneTexts((await render()).element);
    const first = texts.findIndex((text) => text.includes(formatPickupDate("2027-01-02", "en")));
    expect(first).toBeGreaterThan(-1);
    expect(texts[first + 1]).toBe(pickupWhereLine(t, { ...week, moved: true }, "en"));
  });
});

describe("AC9, AC11 (issue 267) — the already card on /supper-club", () => {
  const render = async (query: { from?: string | string[] } = {}) => {
    const element = await supperClubPage(query);
    return { element, html: renderToStaticMarkup(element) };
  };

  /** The page's pane: JoinPage's last section (join-page.tsx), without the header or the left column. */
  const paneOf = (element: ReactNode) => findAll(element, "section").at(-1) ?? null;

  // Issue 221, AC6: "Nothing was charged" is for a refused Pay or Try again, which land with the Pay mark
  // (./actions.test.ts); a plain visit to /supper-club has none, as `{}` below.
  it("AC6 (issue 221): with the Pay mark, the page says nothing was charged", async () => {
    await subscribe(await signIn());
    const { element } = await render({ from: SUPPER_CLUB_FROM_PAY });
    expect(textsOf(renderToStaticMarkup(paneOf(element)))).toContain(t("supperClub.already.nothing"));
  });

  it("AC6 (issue 221): without the mark, as a plain visit to /supper-club lands, it does not", async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(textsOf(renderToStaticMarkup(paneOf(element)))).not.toContain(t("supperClub.already.nothing"));
  });

  it.each([
    ["with the Pay mark", { from: SUPPER_CLUB_FROM_PAY }],
    ["without it", {}],
  ])("AC7 (issue 221): %s, the page links to the account's Upcoming weeks page", async (_case, query) => {
    await subscribe(await signIn());
    const { element } = await render(query);
    expect(findAll(paneOf(element), Button).filter((button) => button.props.href === ACCOUNT_WEEKS_PATH)).toHaveLength(1);
  });

  // Issue 97, AC9: the already card's one link is Upcoming weeks; the confirmation keeps its "Go to your account" (above).
  it('AC9: it has no "Go to your account" link', async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(buttonLabelled(element, en["supperClub.done.account"])).toBeUndefined();
  });

  it("AC5: it is a pane on JoinPage: its own card at the pane's width", async () => {
    await subscribe(await signIn());
    const { element } = await render();
    expect(findAll(element, Shell).map((shell) => shell.props.width)).toEqual(["pane"]);
    expect(findAll(element, Card).map((card) => card.props.width).at(-1)).toBe("pane");
  });

  it("AC5: viewing it writes no event", async () => {
    await subscribe(await signIn());
    await render();
    expect(services.repo.events()).toEqual([]);
  });
});

// Issue 101, AC7: the question mark is the pickers' (`supperClub.pickerLegend`), not the stored name's, so the
// confirmation's labels show the name as stored. The labels are drawn in capitals by their class.
describe("AC7 (issue 101) — the confirmation's labels are the stored names", () => {
  it('AC7: option types stored as "How many people" and "Which menu" label the box with those names, no question mark', async () => {
    services.repo = new InMemoryRepository();
    product = services.repo.addProduct({
      name: "Supper Club",
      cap: 50,
      firstPickupDate: "2027-01-03",
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [
        { name: "How many people", position: 1, options: [{ name: "3–4 people", priceCents: 8000, position: 1 }] },
        { name: "Which menu", position: 2, options: [{ name: "Standard", priceCents: 0, position: 1 }, { name: "Vegan", priceCents: 0, position: 2 }] },
      ],
    });
    await subscribe(await signIn());
    const html = renderToStaticMarkup(await SupperClubDone());
    const box = ["How many people", "3–4 people", "Which menu", "Vegan"];
    expect(inOrder(html, box)).toEqual(box);
    expect(inOrder(html, ["How many people?", "Which menu?"])).toEqual([]);
  });
});

// Issue 316: the confirmation an employee sees. SignupBox prints what it is given (./signup-box.tsx); here the page hands it
// the first charge as stored, what was charged, and the weekly amount less the percent. Who is an employee is
// memberDiscountPercent's (src/employee-discount.test.ts): a marked member and an unmarked one go through the page.
describe("AC10 (issue 316) — an employee's confirmation", () => {
  const boxOf = async () => findAll(await SupperClubDone(), SignupBox)[0]?.props.confirmation;

  it("AC10: for a marked member SignupBox is given the first charge as stored, 7200, and the weekly amount less 10 percent, 7200", async () => {
    services.repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, "10");
    const member = await signIn();
    expect(await services.repo.setEmployee(member.id, true)).not.toBeNull();
    await subscribe(member, { firstChargeCents: 7200, weeklyCents: 8000 });
    expect(await boxOf()).toMatchObject({ firstChargeCents: 7200, weeklyCents: 7200 });
  });

  it("AC10: for an unmarked member it is given both as stored", async () => {
    services.repo.setSetting(EMPLOYEE_DISCOUNT_PERCENT_KEY, "10");
    await subscribe(await signIn(), { firstChargeCents: 8000, weeklyCents: 8000 });
    expect(await boxOf()).toMatchObject({ firstChargeCents: 8000, weeklyCents: 8000 });
  });
});
