// Issue 285: /csa, the summer CSA's sales page. `await Csa(props)` with `next/headers` faked, `notFound` throwing as the
// real one does, and the composition root handing out an InMemoryRepository. This file holds what the page decides and
// what it passes in: which product it shows (AC1, AC2), the price in a size's detail (AC3), the season's dates (AC4), the
// buy form's two targets (AC5, AC8), the pick kept (AC7), the sold-out card's place and what it is given (AC9, AC10), and
// the two photos (AC11). The rules it uses are tested where they live: `currentSeason`'s edges in src/season.test.ts,
// `findSeason`'s Cleveland day in app/csa/season.test.ts, the pickers, the two `next` submits and the account legend
// through the Supper Club page (app/supper-club/page.test.ts), the price line's key in app/meal-pickers.test.ts, the
// sold-out card's own lines in app/supper-club/sold-out-card.test.ts, Photo in components/ui/photo.test.ts.
//
// Issue 286 adds what the page decides for a signed-in member: the payment step and what it is given (AC1–AC5, AC13), the
// sold-out notice after a refused pay (AC6), a member who holds a share (AC7, AC18; issue 267's AC10 and AC11 answer them in
// place with the already card, where AC7 sent them away), and the card that
// stands in the buy card's place when the season is not on sale (AC8–AC10). The words are shareWording's
// (app/csa/payment-wording.test.ts), the section's own behaviour app/payment-section.test.ts's, and onSale's edges
// src/season.test.ts's.
//
// The screen's translator is faked to write each line as its key and values, «key»{values}: no test here reads the
// catalog's words (W1–W24 are checked at the hand-back), the bold lead is read by which catalog line it is (a choice
// between two), and the dates and the year are read as values inside a line.
//
// Issue 98, AC7: /csa has no pane, so its header marks the CSA shares link as the page showing. The header is drawn for
// real here; which links it holds and how it marks them are app/site-header.test.ts's, so here it is that the page's header
// marks its links to /csa, read by where they go.
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { formatUsdWhole } from "@core/money.js";
import { firstPickup, monthDay, pickupWeek, weekdayName } from "@core/pickup-week.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Hint } from "../../components/ui/hint";
import { OptionPicker } from "../../components/ui/option-picker";
import { Panel } from "../../components/ui/panel";
import { Photo } from "../../components/ui/photo";
import { Shell } from "../../components/ui/shell";
import { SiteBar } from "../../components/ui/site-bar";
import { emptyRequest } from "../next-headers-fake";
import { PaymentSection } from "../payment-section";
import { alertTexts, findAll, textsOf } from "../screen-test-helpers";
import { SoldOutCard } from "../supper-club/sold-out-card";
import harvestPhoto from "../../public/photos/csa-harvest.avif";
import sharesPhoto from "../../public/photos/csa-shares.avif";
import { buyShare } from "./actions";
import Csa from "./page";
import { shareWording } from "./payment-wording";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
  farmEmail: undefined as string | undefined,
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
// `notFound` throws as the real one does, so a test can tell it from a redirect and from a page.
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
  getFarmContactEmail: () => services.farmEmail,
}));
vi.mock("../language", () => ({
  getLanguage: async () => "en",
  getEmailLanguageDefault: async () => "en",
  getTranslator: async () => screen.line,
}));

const { line } = screen;

// 2026-12-03 in Cleveland: before the season's first pickup, whenever this suite runs.
const TODAY = new Date("2026-12-03T17:00:00.000Z");

const WEEKLY: ProductInput = {
  name: "Supper Club",
  cap: 50,
  firstPickupDate: "2027-01-03",
  cutoffWeekday: 1,
  cutoffTime: "24:00:00",
  optionTypes: [{ name: "Size", position: 1, options: [{ name: "2 person", priceCents: 5000, position: 1 }] }],
};

/** The season: prepaid, and named as no code would look it up (it is found by `billing`: DEC-064). */
const seasonInput = (over: Partial<ProductInput> = {}): ProductInput => ({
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
  ...over,
});

let season: ProductWithOptions;

/** A fresh repository holding the Supper Club's weekly product and the season. */
const stock = (over: Partial<ProductInput> = {}) => {
  services.repo = new InMemoryRepository();
  services.repo.addProduct(WEEKLY);
  season = services.repo.addProduct(seasonInput(over));
};

// An id the product lacks reads as a string that matches nothing, so a test fails on what it asserts.
const typeId = () => season.optionTypes[0]?.id ?? "no such option type";
const optionId = (option: number) => season.optionTypes[0]?.options[option]?.id ?? "no such option";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
  request.current = emptyRequest();
  services.farmEmail = undefined;
  stock();
});

afterEach(() => {
  vi.useRealTimers();
});

const ADA = "ada@example.com";

/** A member with no name, signed in: the signed-in line is the email one. */
const signIn = async () => {
  const member = await services.repo.createMember({ email: ADA });
  await services.repo.confirmMemberEmail(member.id, new Date());
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
  return member;
};

/** Another member's pending row with its charge out, unanswered: a held share. */
const holdAShare = async (email = "grace@example.com") => {
  const other = await services.repo.createMember({ email });
  const row = await services.repo.savePendingSignup({
    memberId: other.id,
    productId: season.id,
    choices: { [typeId()]: optionId(0) },
    firstChargeCents: 79500,
    weeklyCents: 79500,
    pickupDate: "2027-05-30",
    consentText: "I agree.",
    consentAt: TODAY,
  });
  await services.repo.startSignupCharge(row.subscriptionId, TODAY);
};

const render = async (query: Record<string, string | string[] | undefined> = {}) => Csa({ searchParams: Promise.resolve(query) });

/** The page, or "not found" when it called `notFound()`. */
const outcomeOf = async (query: Record<string, string> = {}): Promise<ReactElement | "not found"> => {
  try {
    return await render(query);
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) return "not found";
    throw e;
  }
};

type PickerProps = ComponentProps<typeof OptionPicker>;
const pickersOf = (element: ReactNode) => findAll(element, OptionPicker).map((picker) => picker.props as unknown as PickerProps);
/** The page's own forms, inside the shell: the header's language switch and Sign out are SiteHeader's. */
const formsOf = (element: ReactNode) => findAll(findAll(element, Shell), "form");
/** `SalesColumns`' two sections inside the shell: the left column, then the right. */
const columnsOf = (element: ReactNode) => {
  const sections = findAll(findAll(element, Shell), "section");
  return { left: sections[0], right: sections.length > 1 ? sections[sections.length - 1] : undefined };
};
/** Every run of text the left column shows, rendered. */
const leftTexts = (element: ReactNode) => {
  const { left } = columnsOf(element);
  return left === undefined ? [] : textsOf(renderToStaticMarkup(left));
};
const soldOutCardOf = (element: ReactNode) => findAll(element, SoldOutCard)[0]?.props as unknown as ComponentProps<typeof SoldOutCard> | undefined;

describe("AC1, AC2 — the season charged up front, through findSeason", () => {
  it("AC1: given a weekly product and one prepaid product, the picker is made from the prepaid product's option types", async () => {
    expect(pickersOf(await render()).map((picker) => picker.name)).toEqual([typeId()]);
  });

  it("AC2: after the season's last pickup date in Cleveland the page calls notFound()", async () => {
    vi.setSystemTime(new Date("2027-11-15T17:00:00.000Z"));
    expect(await outcomeOf()).toBe("not found");
  });
});

describe("AC3 — each size shows its price for the season", () => {
  it("AC3: a priced option's detail holds its whole-dollar price", async () => {
    const details = (pickersOf(await render())[0]?.options ?? []).map((option) => option.detail ?? "");
    expect(details).toEqual([expect.stringContaining(formatUsdWhole(79500)), expect.stringContaining(formatUsdWhole(39500))]);
  });
});

// Two seasons that differ in every value the page reads from the row: the dates, the year and the pickup day counts.
const SEASONS = [
  {
    what: "June 1 to October 31 2027, picked up on day 2 only",
    row: { firstPickupDate: "2027-06-01", lastPickupDate: "2027-10-31", pickupFirstOffset: 2, pickupLastOffset: 2 },
    first: "2027-06-01",
    last: "2027-10-26",
    year: "2027",
    lead: () => line("csa.pickupWhenOneDay", { day: weekdayName("2027-06-01", "en") }),
    notLead: "«csa.pickupWhenDays»",
  },
  {
    what: "June 2 to October 29 2028, picked up on days 5 to 7",
    row: { firstPickupDate: "2028-06-02", lastPickupDate: "2028-10-29", pickupFirstOffset: 5, pickupLastOffset: 7 },
    first: "2028-06-02",
    last: "2028-10-29",
    year: "2028",
    lead: () => line("csa.pickupWhenDays", { first: weekdayName("2028-06-02", "en"), last: weekdayName("2028-06-04", "en") }),
    notLead: "«csa.pickupWhenOneDay»",
  },
] as const;

describe.each(SEASONS)("AC4 — the season's dates come from the product's row: $what", ({ row, first, last, year, lead, notLead }) => {
  beforeEach(() => {
    stock(row);
  });

  it("AC4: the hint under the picker is given the first and last pickup days, as month and day", async () => {
    const [form] = formsOf(await render());
    const hints = findAll(form, Hint).map((hint) => String(hint.props.children));
    expect(hints.filter((hint) => hint.includes(monthDay(first, "en")) && hint.includes(monthDay(last, "en")))).toHaveLength(1);
  });

  it("AC4: the pickup paragraph's second part is given the same two days, and the year of the last", async () => {
    const texts = leftTexts(await render());
    expect(texts.filter((text) => text.includes(monthDay(first, "en")) && text.includes(monthDay(last, "en")) && text.includes(year))).toHaveLength(1);
  });

  it("AC4: the pickup paragraph's bold lead is the line for its pickup days, given their weekdays", async () => {
    const texts = leftTexts(await render());
    expect(texts).toContain(lead());
    expect(texts.filter((text) => text.startsWith(notLead))).toEqual([]);
  });
});

describe("AC5 — signed out, the picker and both buttons are one form", () => {
  it("AC5: the page holds one form, method get, to /csa/continue, with the picker inside it", async () => {
    const element = await render();
    expect(formsOf(element).map((form) => [form.props.method, form.props.action])).toEqual([["get", "/csa/continue"]]);
    expect(findAll(formsOf(element)[0], OptionPicker)).toHaveLength(1);
  });
});

describe("AC7 — coming back, the size is still picked", () => {
  it("AC7: /csa?<option type id>=<the second option's id> has the second option selected", async () => {
    expect(pickersOf(await render({ [typeId()]: optionId(1) })).map((picker) => picker.selected)).toEqual([optionId(1)]);
  });

  it("AC7: a value that is not one of the type's options leaves the first option selected", async () => {
    expect(pickersOf(await render({ [typeId()]: "not-an-option" })).map((picker) => picker.selected)).toEqual([optionId(0)]);
  });
});

describe("AC8 — signed in, the picker stays in its GET form to /csa", () => {
  beforeEach(async () => {
    await signIn();
  });

  it("AC8: the picker stays, inside a GET form to /csa", async () => {
    const element = await render();
    expect(formsOf(element).map((form) => [form.props.method, form.props.action])).toEqual([["get", "/csa"]]);
    expect(findAll(formsOf(element)[0], OptionPicker)).toHaveLength(1);
  });
});

describe("AC9 — at the cap, the sold-out card stands in the buy card's place", () => {
  /** The right column at the cap holds the card, and no form, picker or buy card. */
  const expectSoldOut = (element: ReactNode) => {
    const { right } = columnsOf(element);
    expect(right).toBeDefined();
    expect(findAll(right, SoldOutCard)).toHaveLength(1);
    expect(findAll(right, "form")).toEqual([]);
    expect(findAll(right, OptionPicker)).toEqual([]);
    expect(findAll(right, Card)).toEqual([]);
  };

  it("AC9: a visitor at the cap sees SoldOutCard in the right column, and no form, OptionPicker or buy card", async () => {
    stock({ cap: 1 });
    await holdAShare();
    expectSoldOut(await render());
  });

  it("AC9: a signed-in member at the cap sees the same", async () => {
    stock({ cap: 1 });
    await holdAShare();
    await signIn();
    expectSoldOut(await render());
  });

  it("AC9: the left column at the cap is what it is below the cap", async () => {
    stock({ cap: 1 });
    const below = columnsOf(await render()).left;
    await holdAShare();
    const at = columnsOf(await render()).left;
    expect(below).toBeDefined();
    expect(at).toBeDefined();
    const belowHtml = below === undefined ? "" : renderToStaticMarkup(below);
    expect(belowHtml).not.toBe("");
    expect(at === undefined ? "" : renderToStaticMarkup(at)).toBe(belowHtml);
  });

  it("AC9: one held share short of the cap, the buy card stands and no SoldOutCard", async () => {
    stock({ cap: 2 });
    await holdAShare();
    const element = await render();
    expect(findAll(element, SoldOutCard)).toEqual([]);
    expect(pickersOf(element)).toHaveLength(1);
  });

  it("AC9: payError=soldout below the cap changes nothing: the buy card stands and no SoldOutCard", async () => {
    const element = await render({ payError: "soldout" });
    expect(findAll(element, SoldOutCard)).toEqual([]);
    expect(pickersOf(element)).toHaveLength(1);
  });

  it("AC9: a payError at the cap changes nothing: the sold-out card stands", async () => {
    stock({ cap: 1 });
    await holdAShare();
    expectSoldOut(await render({ payError: "declined" }));
  });
});

describe("AC10 — what /csa gives the sold-out card", () => {
  beforeEach(async () => {
    stock({ cap: 1 });
    await holdAShare();
  });

  it.each([["with no payError", {}]])("AC10: it gives no notice %s: the prop is absent, never an empty string", async (_what, query) => {
    const props = soldOutCardOf(await render(query));
    expect(props).toBeDefined();
    expect(props?.notice).toBeUndefined();
  });

  it("AC10: the farm's email, when set, is what the card is given; unset it is given none", async () => {
    const unset = soldOutCardOf(await render());
    expect(unset).toBeDefined();
    expect(unset?.email).toBeUndefined();
    services.farmEmail = "farm@ohiocityfarm.com";
    expect(soldOutCardOf(await render())?.email).toBe("farm@ohiocityfarm.com");
  });
});

describe("AC11 — the left column's two photos", () => {
  const photosOf = (element: ReactNode) => findAll(columnsOf(element).left, Photo).map((photo) => photo.props as unknown as ComponentProps<typeof Photo>);

  it("AC11: the left column holds exactly two Photos: the harvest's file, then the shares' file, each as imported", async () => {
    expect(photosOf(await render()).map((photo) => photo.file)).toEqual([harvestPhoto, sharesPhoto]);
  });

  it("AC11: the second Photo stands inside the sizes Panel", async () => {
    const panels = findAll(columnsOf(await render()).left, Panel);
    expect(panels.flatMap((panel) => findAll(panel, Photo)).map((photo) => photo.props.file)).toEqual([sharesPhoto]);
  });

  it("AC11: each Photo has an alt that is not empty", async () => {
    const photos = photosOf(await render());
    expect(photos).toHaveLength(2);
    expect(photos.filter((photo) => typeof photo.alt !== "string" || photo.alt.trim() === "")).toEqual([]);
  });
});

// Issue 286. The payment step's props, read off the right column's PaymentSection.
type PaymentProps = ComponentProps<typeof PaymentSection>;
const paymentsOf = (element: ReactNode) => findAll(columnsOf(element).right, PaymentSection).map((section) => section.props as unknown as PaymentProps);

/** A member's share, paid: an active subscription to the season. */
const holdOwnShare = async (memberId: string) => {
  const row = await services.repo.savePendingSignup({
    memberId,
    productId: season.id,
    choices: { [typeId()]: optionId(0) },
    firstChargeCents: 79500,
    weeklyCents: 79500,
    pickupDate: "2027-05-30",
    consentText: "I agree.",
    consentAt: TODAY,
  });
  await services.repo.confirmSignupRows(row.ledgerId, "PAYMENT_SHARE", row.amountCents, TODAY);
};

describe("AC1 (issue 286) — signed in with no share, the buy card holds the payment step", () => {
  beforeEach(async () => {
    await signIn();
  });

  it("AC1: the buy card holds the signed-in line and one PaymentSection", async () => {
    const element = await render();
    expect(findAll(element, "p").map((p) => p.props.children)).toContain(line("supperClub.signedInAs", { email: ADA }));
    expect(paymentsOf(element)).toHaveLength(1);
  });

  it("AC1: it is given each size's wording, made by shareWording for that size's price and name with the season's first pickup", async () => {
    const first = firstPickup(season, TODAY, []);
    expect(paymentsOf(await render())[0]?.wordings).toEqual({
      "79500": shareWording(line, { priceCents: 79500, sizeName: "Full share", firstPickup: first, language: "en" }),
      "39500": shareWording(line, { priceCents: 39500, sizeName: "Half share", firstPickup: first, language: "en" }),
    });
  });

  it("AC1: with a size picked, it is given that pick and each size's price by option id", async () => {
    const props = paymentsOf(await render({ [typeId()]: optionId(1) }))[0];
    expect(props?.choices).toEqual({ [typeId()]: optionId(1) });
    expect(props?.prices).toEqual([
      {
        typeId: typeId(),
        options: [
          { id: optionId(0), priceCents: 79500 },
          { id: optionId(1), priceCents: 39500 },
        ],
      },
    ]);
  });

  it("AC1: its text has no weekly label at all, never an empty one", async () => {
    const props = paymentsOf(await render())[0];
    expect(props).toBeDefined();
    expect(props?.text).not.toHaveProperty("weeklyLabel");
  });

  it("AC2: its pay action is buyShare", async () => {
    expect(paymentsOf(await render())[0]?.action).toBe(buyShare);
  });

  it.each(["consent", "declined", "error"] as const)("AC3, AC5: payError=%s from a refused pay is handed to it", async (payError) => {
    expect(paymentsOf(await render({ payError, [typeId()]: optionId(1) }))[0]?.payError).toBe(payError);
  });

  it("AC1: a visitor gets no PaymentSection", async () => {
    request.current = emptyRequest();
    expect(findAll(await render(), PaymentSection)).toEqual([]);
  });
});

describe("AC13 (issue 286) — the payment step's first pickup is the season's own", () => {
  it("AC13: with the first week closed, the wordings are made with the next open week, as firstPickup gives it over the changed weeks", async () => {
    const closed = { weekOf: "2027-05-30", closedAt: new Date("2026-11-01T12:00:00.000Z"), note: "Farm closed", firstDay: null, lastDay: null };
    await services.repo.savePickupWeek(season.id, closed);
    await signIn();
    const next = firstPickup(season, TODAY, [closed]);
    expect(next.weekOf).toBe("2027-06-06");
    expect(paymentsOf(await render())[0]?.wordings["79500"]).toEqual(
      shareWording(line, { priceCents: 79500, sizeName: "Full share", firstPickup: next, language: "en" }),
    );
  });
});

describe("AC6 (issue 286) — the last share went while they paid", () => {
  it("AC6: at the cap, payError=soldout gives the sold-out card its notice, the CSA's own line", async () => {
    stock({ cap: 1 });
    await holdAShare();
    await signIn();
    expect(soldOutCardOf(await render({ payError: "soldout" }))?.notice).toBe(line("csa.soldOut.notice"));
  });
});

// Issue 267, AC10: a share holder is answered in place, the already card standing in the buy card's place; a redirect fails
// the test on where it went.
const inPlace = async (query: Record<string, string | string[] | undefined> = {}) => {
  try {
    const element = await render(query);
    return { element, html: renderToStaticMarkup(element) };
  } catch (e) {
    const to = (e as { redirectTo?: unknown } | null)?.redirectTo;
    if (typeof to === "string") expect.fail(`the page redirected to ${to}`);
    throw e;
  }
};

describe("AC7, AC18 (issue 286) — a member who holds a share", () => {
  it("AC10 (issue 267): a member with an active share sees the already card in place: its title, one link to /account, and no buy form", async () => {
    await holdOwnShare((await signIn()).id);
    const { element, html } = await inPlace();
    expect(textsOf(html)).toContain(line("csa.already.title"));
    expect(findAll(findAll(element, Shell), Button).filter((button) => button.props.href === "/account")).toHaveLength(1);
    expect(formsOf(element)).toEqual([]);
    expect(textsOf(html)).not.toContain(line("csa.buyTitle"));
  });

  it("AC18: a member whose only subscription is the Supper Club's sees the payment step", async () => {
    const member = await signIn();
    const club = await services.repo.findProductByName("Supper Club");
    const [size] = club?.optionTypes ?? [];
    const row = await services.repo.savePendingSignup({
      memberId: member.id,
      productId: club?.id ?? "no Supper Club",
      choices: { [size?.id ?? "no size type"]: size?.options[0]?.id ?? "no size" },
      firstChargeCents: 5000,
      weeklyCents: 5000,
      pickupDate: "2027-01-03",
      consentText: "I agree.",
      consentAt: TODAY,
    });
    await services.repo.confirmSignupRows(row.ledgerId, "PAYMENT_CLUB", row.amountCents, TODAY);
    expect(paymentsOf(await render())).toHaveLength(1);
  });
});

// The card that stands in the buy card's place when the season is not on sale: the sold-out card, given other lines (a choice
// between lines, so each is read by its catalog key) and the date as a value inside its body.
describe("AC8–AC10 (issue 286) — not on sale, the sold-out card with the window's lines", () => {
  const expectCard = async (title: string, body: string) => {
    await signIn();
    const element = await render({ [typeId()]: optionId(1) });
    expect(soldOutCardOf(element)).toMatchObject({ title, body });
    expect(findAll(element, PaymentSection)).toEqual([]);
  };

  it("AC8: before sales open, the card gives the opening date as Cleveland's month and day", async () => {
    // 03:00 UTC on March 2 is the evening of March 1 in Cleveland.
    stock({ salesOpen: new Date("2027-03-02T03:00:00.000Z") });
    await expectCard(line("csa.notOpen.title"), line("csa.notOpen.body", { date: monthDay("2027-03-01", "en") }));
  });

  it("AC9: after sales close, the card gives the closing date as Cleveland's month and day", async () => {
    // 03:30 UTC on December 1 is the evening of November 30 in Cleveland.
    stock({ salesClose: new Date("2026-12-01T03:30:00.000Z") });
    await expectCard(line("csa.closed.title"), line("csa.closed.body", { date: monthDay("2026-11-30", "en") }));
  });

  it("AC10: with no sales close and the first pickup past the season's last week, the card is closed with the body that names no date", async () => {
    // October 19 2027: past the cutoff of the last week (October 24's, picked up Tuesday October 26).
    vi.setSystemTime(new Date("2027-10-19T16:00:00.000Z"));
    await expectCard(line("csa.closed.title"), line("csa.closed.bodyNoDate"));
  });
});

// Issue 286, AC19: a share payment whose answer was lost. The member's own pending row, its charge out: the row decides what
// the card shows, never the URL, as on the Supper Club page (app/supper-club/page.test.ts, AC25 and AC26).
/** The signed-in member's own share row, a Half share for the week of May 30, with its charge out and no answer. */
const strandShare = async (memberId: string) => {
  const row = await services.repo.savePendingSignup({
    memberId,
    productId: season.id,
    choices: { [typeId()]: optionId(1) },
    firstChargeCents: 39500,
    weeklyCents: 39500,
    pickupDate: "2027-05-30",
    consentText: "I agree.",
    consentAt: TODAY,
  });
  await services.repo.startSignupCharge(row.subscriptionId, TODAY);
};

/** The page, rendered, and its runs of text in document order. */
const rendered = async (query: Record<string, string | string[] | undefined> = {}) => {
  const element = await render(query);
  const html = renderToStaticMarkup(element);
  return { element, html, texts: textsOf(html) };
};

/** Where the retry notice and the payment step's legend fall in the page's text, so one can be read as above the other. */
const retryThenLegend = (texts: string[]) => ({
  retry: texts.indexOf(line("supperClub.retryNotice")),
  legend: texts.findIndex((text) => text.startsWith("«supperClub.paymentLegend»")),
});

describe("AC19 (issue 286) — a share payment whose answer was lost", () => {
  it("AC19: the card has no size picker; it shows the signed-in line, then the retry notice, then the payment step", async () => {
    await strandShare((await signIn()).id);
    const { element, texts } = await rendered();
    expect(pickersOf(element)).toEqual([]);
    expect(findAll(element, "p").map((p) => p.props.children)).toContain(line("supperClub.signedInAs", { email: ADA }));
    expect(paymentsOf(element)).toHaveLength(1);
    const { retry, legend } = retryThenLegend(texts);
    expect(retry).toBeGreaterThanOrEqual(0);
    expect(legend).toBeGreaterThan(retry);
  });

  it("AC19: the payment step is for the row's own size and price, with its own week's first pickup, whatever the query picks", async () => {
    // May 26 2027: past the cutoff of the row's week (May 30), so the first week still open is June 6's.
    const now = new Date("2027-05-26T16:00:00.000Z");
    vi.setSystemTime(now);
    await strandShare((await signIn()).id);
    expect(firstPickup(season, now, []).weekOf).toBe("2027-06-06");
    const props = paymentsOf(await render({ [typeId()]: optionId(0) }))[0];
    expect(props?.choices).toEqual({ [typeId()]: optionId(1) });
    expect(props?.wordings["39500"]).toEqual(
      shareWording(line, { priceCents: 39500, sizeName: "Half share", firstPickup: pickupWeek(season, "2027-05-30", null), language: "en" }),
    );
  });

  it("AC19: at the cap, held by the row itself, the member sees the payment step and no sold-out card", async () => {
    stock({ cap: 1 });
    await strandShare((await signIn()).id);
    const element = await render({ payError: "soldout" });
    expect(soldOutCardOf(element)).toBeUndefined();
    expect(paymentsOf(element)).toHaveLength(1);
  });

  it("AC19: payError=error is not shown over it: the only alert is the retry notice", async () => {
    await strandShare((await signIn()).id);
    const { html } = await rendered({ payError: "error" });
    expect(alertTexts(html)).toEqual([line("supperClub.retryNotice")]);
  });

  it("AC19: with no row out, payError=unknown shows the retry notice above the payment step, under the size picker", async () => {
    await signIn();
    const { element, html, texts } = await rendered({ payError: "unknown", [typeId()]: optionId(1) });
    expect(pickersOf(element)).toHaveLength(1);
    expect(alertTexts(html)).toEqual([line("supperClub.retryNotice")]);
    const { retry, legend } = retryThenLegend(texts);
    expect(retry).toBeGreaterThanOrEqual(0);
    expect(legend).toBeGreaterThan(retry);
  });
});

// Issue 286, AC20: a refused pay lands on /csa#buy (app/csa/actions.test.ts), so the card it lands on carries id="buy".
/** The runs of text inside the one element whose id is `buy`, read from the markup; null when no element, or more than one, has it. */
const textsUnderBuy = (html: string): string[] | null => {
  const opens = [...html.matchAll(/<(\w+)\b[^>]*\bid="buy"[^>]*>/g)];
  const [open] = opens;
  if (opens.length !== 1 || open === undefined) return null;
  const tag = open[1] ?? "";
  const start = (open.index ?? 0) + open[0].length;
  const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  tags.lastIndex = start;
  let depth = 1;
  for (let match = tags.exec(html); match !== null; match = tags.exec(html)) {
    depth += match[1] === "/" ? -1 : 1;
    if (depth === 0) return textsOf(html.slice(start, match.index));
  }
  return null;
};

describe("AC20 (issue 286) — the card a refused pay lands on carries id=\"buy\"", () => {
  it("AC20: signed in, after a decline, the one element with id=\"buy\" holds the buy card's title and the decline notice", async () => {
    await signIn();
    const { html } = await rendered({ payError: "declined", [typeId()]: optionId(1) });
    expect(textsUnderBuy(html)).toEqual(expect.arrayContaining([line("csa.buyTitle"), line("supperClub.payDeclined")]));
  });

  it("AC11 (issue 267): a share holder after a refused Pay, with the Pay mark: the one element with id=\"buy\" holds the already card's title and the nothing-was-charged line", async () => {
    await holdOwnShare((await signIn()).id);
    const { html } = await inPlace({ from: "pay" });
    expect(textsUnderBuy(html)).toEqual(expect.arrayContaining([line("csa.already.title"), line("supperClub.already.nothing")]));
  });

  it("AC20: at the cap, after the last share went, the one element with id=\"buy\" holds the sold-out card's title and its notice", async () => {
    stock({ cap: 1 });
    await holdAShare();
    await signIn();
    const { html } = await rendered({ payError: "soldout" });
    expect(textsUnderBuy(html)).toEqual(expect.arrayContaining([line("csa.soldOut.title"), line("csa.soldOut.notice")]));
  });
});

describe("AC7 (issue 98) — the CSA shares link is marked on /csa", () => {
  it("AC7: signed out, on /csa with no pane, the header's links to /csa, in the bar and in the drawer, are each marked as the page showing", async () => {
    const element = await render();
    const headers = findAll(element, SiteBar).filter((bar) => bar.props.as === "header");
    expect(headers).toHaveLength(1);
    const toCsa = findAll(headers, Button).filter((button) => button.props.href === "/csa");
    expect(toCsa.map((button) => button.props.current)).toEqual([true, true]);
  });
});
