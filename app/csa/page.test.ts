// Issue 285: /csa, the summer CSA's sales page. `await Csa(props)` with `next/headers` faked, `notFound` throwing as the
// real one does, and the composition root handing out an InMemoryRepository. This file holds what the page decides and
// what it passes in: which product it shows (AC1, AC2), the price in a size's detail (AC3), the season's dates (AC4), the
// buy form's two targets (AC5, AC8), the pick kept (AC7), the sold-out card's place and what it is given (AC9, AC10), and
// the two photos (AC11). The rules it uses are tested where they live: `currentSeason`'s edges in src/season.test.ts,
// `findSeason`'s Cleveland day in app/csa/season.test.ts, the pickers, the two `next` submits and the account legend
// through the Supper Club page (app/supper-club/page.test.ts), the price line's key in app/meal-pickers.test.ts, the
// sold-out card's own lines in app/supper-club/sold-out-card.test.ts, Photo in components/ui/photo.test.ts.
//
// The screen's translator is faked to write each line as its key and values, «key»{values}: no test here reads the
// catalog's words (W1–W24 are checked at the hand-back), the bold lead is read by which catalog line it is (a choice
// between two), and the dates and the year are read as values inside a line.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { formatUsdWhole } from "@core/money.js";
import { monthDay, weekdayName } from "@core/pickup-week.js";
import type { ProductInput, ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Hint } from "../../components/ui/hint";
import { OptionPicker } from "../../components/ui/option-picker";
import { Panel } from "../../components/ui/panel";
import { Photo } from "../../components/ui/photo";
import { Shell } from "../../components/ui/shell";
import { emptyRequest } from "../next-headers-fake";
import { findAll, textsOf } from "../screen-test-helpers";
import { PaymentSection } from "../supper-club/payment-section";
import { SoldOutCard } from "../supper-club/sold-out-card";
import Csa from "./page";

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

describe("AC8 — signed in, the account step names the member and there is nothing to pay with", () => {
  beforeEach(async () => {
    await signIn();
  });

  it("AC8: the picker stays, inside a GET form to /csa", async () => {
    const element = await render();
    expect(formsOf(element).map((form) => [form.props.method, form.props.action])).toEqual([["get", "/csa"]]);
    expect(findAll(formsOf(element)[0], OptionPicker)).toHaveLength(1);
  });

  it("AC8: the card shows the signed-in line, and no button named next, no form to /csa/continue and no PaymentSection", async () => {
    const element = await render();
    expect(findAll(element, "p").map((p) => p.props.children)).toContain(line("supperClub.signedInAs", { email: ADA }));
    expect(findAll(findAll(element, Shell), Button).filter((button) => button.props.name === "next")).toEqual([]);
    expect(formsOf(element).filter((form) => form.props.action === "/csa/continue")).toEqual([]);
    expect(findAll(element, PaymentSection)).toEqual([]);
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

  it.each([
    ["with no payError", {}],
    ["with payError=soldout", { payError: "soldout" }],
  ])("AC10: it gives no notice %s: the prop is absent, never an empty string", async (_what, query) => {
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

  it("AC11: the left column holds exactly two Photos: the farm, wide, then the shares, classic", async () => {
    expect(photosOf(await render())).toEqual([
      expect.objectContaining({ shape: "wide", src: "/photos/csa-farm.avif" }),
      expect.objectContaining({ shape: "classic", src: "/photos/csa-shares.avif" }),
    ]);
  });

  it("AC11: the second Photo stands inside the sizes Panel", async () => {
    const panels = findAll(columnsOf(await render()).left, Panel);
    expect(panels.flatMap((panel) => findAll(panel, Photo)).map((photo) => photo.props.src)).toEqual(["/photos/csa-shares.avif"]);
  });

  it("AC11: each Photo has an alt that is not empty", async () => {
    const photos = photosOf(await render());
    expect(photos).toHaveLength(2);
    expect(photos.filter((photo) => typeof photo.alt !== "string" || photo.alt.trim() === "")).toEqual([]);
  });

  it("AC11: each Photo's src names a file under public/", async () => {
    const photos = photosOf(await render());
    expect(photos).toHaveLength(2);
    const missing = photos.filter((photo) => !existsSync(fileURLToPath(new URL(`../../public${photo.src}`, import.meta.url))));
    expect(missing).toEqual([]);
  });
});
