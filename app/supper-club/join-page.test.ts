// Issue 77: JoinPage, the one home for the Supper Club's header, shell and left column, takes over what
// app/supper-club/layout.test.ts pinned (AC2 and AC3 of issue 55: the header by who is signed in), and
// BackToChoices. `await JoinPage(props)` rendered through react-dom/server with `next/headers` faked.
// SiteHeader is faked: its markup (the Sign in link's path, aria-current, wide-only, Sign out) is
// app/site-header.test.ts's, and here is read what JoinPage asks it for. What a width does to the page
// (AC3 and AC11 at lg and below) is measured in e2e/supper-club.spec.ts.
// Issue 322: the left column rewritten in the mockup's order (AC1, AC3 to AC8). The translator is a stand-in that writes
// each key in guillemets, as app/not-found.test.ts's does, so which catalog line sits where is read by its key and no
// test reads the page's words (AC9 checks them by hand). The photo's real size in a browser is e2e/supper-club.spec.ts's.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../next-headers-fake";
import { findAll, redirectOf, textsOf, utilitiesOf } from "../screen-test-helpers";
import { SiteHeader } from "../site-header";
import { BulletList } from "../../components/ui/bullet-list";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { DishRows } from "../../components/ui/dish-rows";
import { Eyebrow } from "../../components/ui/eyebrow";
import { Heading } from "../../components/ui/heading";
import { Hint } from "../../components/ui/hint";
import { Panel } from "../../components/ui/panel";
import { Photo } from "../../components/ui/photo";
import { SectionTitle } from "../../components/ui/section-title";
import { Shell } from "../../components/ui/shell";
import { TextLink } from "../../components/ui/text-link";
import { en } from "../../src/messages/en";
import week1 from "../../public/photos/supper-club-week-1.jpg";
import { BackToChoices, JoinPage } from "./join-page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
  contactEmail: undefined as string | undefined,
}));
/** What `getFarmContactEmail` returns while `FARM_CONTACT_EMAIL` is set: an address that is no catalog line. */
const CONTACT_EMAIL = "farm@example.com";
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
  getFarmContactEmail: () => services.contactEmail,
}));
vi.mock("../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
vi.mock("../language", () => ({
  getLanguage: async () => "en",
  getTranslator: async () => (key: string) => `«${key}»`,
}));

const CHILD = createElement("p", null, "child");
const RETURN_TO = "ocf_return_to";

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  services.contactEmail = CONTACT_EMAIL;
  vi.mocked(SiteHeader).mockClear();
});

const signIn = async () => {
  const member = await services.repo.createMember({ email: "ada@example.com" });
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  request.current.cookies = { ...request.current.cookies, ocf_session: signSession({ subjectId: member.id, expiresAt }, services.secret) };
};

const render = async (pane: "none" | "create-account" | "sign-in" | "done" | "already") => {
  const element = await JoinPage({ pane, children: CHILD });
  return { element, html: renderToStaticMarkup(element) };
};

describe("no pane: the Supper Club page", () => {
  it('AC4: signed out it opens with the header asked for with account "sign-in", at every width', async () => {
    const { html } = await render("none");
    expect(SiteHeader).toHaveBeenCalledWith({ account: "sign-in", wideOnly: false, current: "supper-club" });
    expect(textsOf(html)[0]).toBe("the header");
  });

  // Issue 97: signed in, the header reads the session itself, whatever `account` JoinPage passes.
  it("AC4 (issue 97): signed in it redirects nowhere, and asks for the same header", async () => {
    await signIn();
    const { html } = await render("none");
    expect(SiteHeader).toHaveBeenCalledWith({ account: "sign-in", wideOnly: false, current: "supper-club" });
    expect(textsOf(html).slice(-1)).toEqual(["child"]);
  });

  it("AC3: it is the page shell, and the slot comes last", async () => {
    const { element, html } = await render("none");
    expect(findAll(element, Shell).map((shell) => shell.props.width)).toEqual(["page"]);
    expect(textsOf(html).slice(-1)).toEqual(["child"]);
  });
});

describe.each(["create-account", "sign-in"] as const)("pane %s", (pane) => {
  it(`AC3: ${pane} is the pane shell, and the slot comes last`, async () => {
    const { element, html } = await render(pane);
    expect(findAll(element, Shell).map((shell) => shell.props.width)).toEqual(["pane"]);
    expect(textsOf(html).slice(-1)).toEqual(["child"]);
  });

  it(`AC11: ${pane} asks for a header whose Sign in is wide-only`, async () => {
    await render(pane);
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ wideOnly: true }));
  });

  it(`AC12: a signed-in member on ${pane} is redirected to /supper-club`, async () => {
    await signIn();
    expect(await redirectOf(JoinPage({ pane, children: CHILD }))).toBe("/supper-club");
  });
});

describe.each(["done", "already"] as const)("issue 56 — pane %s", (pane) => {
  it(`AC5: a signed-in member on ${pane} is not sent away: the pane is for them`, async () => {
    await signIn();
    expect(textsOf((await render(pane)).html).slice(-1)).toEqual(["child"]);
  });

  it(`AC13: ${pane} is the pane shell, and the slot comes last`, async () => {
    await signIn();
    const { element, html } = await render(pane);
    expect(findAll(element, Shell).map((shell) => shell.props.width)).toEqual(["pane"]);
    expect(textsOf(html).slice(-1)).toEqual(["child"]);
  });

  it(`AC4 (issue 97): ${pane}'s header shows at every width`, async () => {
    await signIn();
    await render(pane);
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ wideOnly: false }));
  });
});

describe("AC5 — the header's Sign in marked current", () => {
  it('AC5: on the sign-in pane the header is asked for with "sign-in-current"', async () => {
    await render("sign-in");
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ account: "sign-in-current" }));
  });

  it('AC5: on the Create Account pane it is asked for with "sign-in", not current', async () => {
    await render("create-account");
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ account: "sign-in" }));
  });
});

describe("AC6 — BackToChoices", () => {
  const backLink = async () => {
    const [link] = findAll(await BackToChoices(), Button);
    return link;
  };

  it('AC6: it reads "Back to your choices", a quiet back link', async () => {
    const link = await backLink();
    expect(link?.props).toMatchObject({ kind: "quiet", back: true });
  });

  it("AC6: it goes to the return path in the cookie", async () => {
    request.current.cookies = { [RETURN_TO]: "/supper-club?size=four&menu=vegan" };
    expect((await backLink())?.props.href).toBe("/supper-club?size=four&menu=vegan");
  });

  it("AC6: with no cookie it goes to /supper-club", async () => {
    expect((await backLink())?.props.href).toBe("/supper-club");
  });

  it("AC6: an unsafe value gives /", async () => {
    request.current.cookies = { [RETURN_TO]: "//evil.com" };
    expect((await backLink())?.props.href).toBe("/");
  });
});

describe("AC1 (issue 63) — the list's look has one home", () => {
  it("AC1, issue 230: the left column's one list, every week, is a BulletList of five items", async () => {
    const { element } = await render("none");
    expect(findAll(element, BulletList).map((list) => (list.props.items as unknown[]).length)).toEqual([5]);
  });

  // Issue 322 retargets this to DishRows. Its marks are Badges, whose look is semibold, so "bold" here is strong, b and
  // font-bold only.
  it("issue 230: the sample week's panel is one DishRows of its five rows, no dish set in strong, b or font-bold", async () => {
    const { element } = await render("none");
    const [panel] = findAll(element, Panel);
    expect(panel).toBeDefined();
    expect(findAll(panel, DishRows).map((list) => (list.props.rows as unknown[]).length)).toEqual([5]);
    expect(renderToStaticMarkup(panel)).not.toMatch(/font-bold|<strong|<b>/);
  });
});

describe("AC17 — the page's cards fill their columns", () => {
  it.each(["none", "create-account", "sign-in", "done", "already"] as const)('AC17: on pane %s the left column\'s card uses width="fill"', async (pane) => {
    if (pane === "done" || pane === "already") await signIn();
    const { element } = await render(pane);
    expect(findAll(element, Card).map((card) => card.props.width)).toEqual(["fill"]);
  });
});

// Issue 260: the header marks the Supper Club page's link on that page (the two calls above), and no link on a pane's page.
describe("AC3 (issue 260) — the pane pages mark no link", () => {
  it.each(["create-account", "sign-in", "done", "already"] as const)("AC3: on pane %s the header is asked for with no current page", async (pane) => {
    if (pane === "done" || pane === "already") await signIn();
    await render(pane);
    expect(vi.mocked(SiteHeader).mock.calls.map(([props]) => props.current)).toEqual([undefined]);
  });
});

// Issue 322: the left column, read through the key-echo translator.
type Element = ReactElement<Record<string, unknown>>;
const key = (name: string) => `«${name}»`;

/** The catalog keys the stand-in translator wrote anywhere under `node`, in document order. */
function keysIn(node: ReactNode): string[] {
  if (typeof node === "string") return /^«[^»]+»$/.test(node) ? [node] : [];
  if (Array.isArray(node)) return node.flatMap((child) => keysIn(child as ReactNode));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return keysIn(node.props.children as ReactNode);
}

/** Whether `inner` is `node` or anywhere under it. */
const holds = (node: ReactNode, inner: ReactNode): boolean =>
  node === inner ||
  (Array.isArray(node) ? node.some((child) => holds(child as ReactNode, inner)) : isValidElement<Record<string, unknown>>(node) && holds(node.props.children as ReactNode, inner));

/** Every element under `node`, itself included, in document order. */
function elementsOf(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap((child) => elementsOf(child as ReactNode));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elementsOf(node.props.children as ReactNode)];
}

/** The two columns: the left one, the first section; the right one, the innermost section holding the page's card. */
const columnsOf = (element: ReactNode) => {
  const sections = findAll(element, "section");
  return { left: sections[0], right: sections.filter((section) => holds(section, CHILD)).at(-1) };
};

const leftColumn = async () => {
  const { left } = columnsOf((await render("none")).element);
  expect(left).toBeDefined();
  return left as Element;
};

/** The catalog keys under `node`, and each TextLink's text where it stands, in document order. */
function readsIn(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap((child) => readsIn(child as ReactNode));
  if (isValidElement<Record<string, unknown>>(node) && node.type === TextLink) return [String(node.props.children)];
  if (isValidElement<Record<string, unknown>>(node)) return readsIn(node.props.children as ReactNode);
  return keysIn(node);
}

/**
 * The left column as a reader meets it, in document order: each Eyebrow, Heading, Photo, Button, Card and Panel, and
 * each paragraph by the keys and link text it holds. A paragraph that only wraps a Button is read as that Button.
 */
function columnOrder(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap((child) => columnOrder(child as ReactNode));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const named = new Map<unknown, string>([
    [Eyebrow, "Eyebrow"],
    [Heading, "Heading"],
    [Photo, "Photo"],
    [Button, "Button"],
    [Card, "Card"],
    [Panel, "Panel"],
  ]);
  const name = named.get(node.type);
  if (name === "Card" || name === "Panel" || name === "Photo") return [name];
  if (name) return [[name, ...keysIn(node)].join(" ")];
  if (node.type === "p" && findAll(node.props.children as ReactNode, Button).length === 0) return [["p", ...readsIn(node.props.children as ReactNode)].join(" ")];
  return columnOrder(node.props.children as ReactNode);
}

const SAMPLE_KINDS = ["grain", "veggie", "salad", "soup"] as const;

describe("AC1 (issue 322) — the photo under the title", () => {
  it("AC1: the left column holds one Photo, the imported week-1 file with the photo's alternative text, after the Heading and before the welcome paragraph", async () => {
    const left = await leftColumn();
    const photos = findAll(left, Photo);
    expect(photos.map((photo) => photo.props)).toEqual([{ file: week1, alt: key("supperClub.photoAlt") }]);
    const order = elementsOf(left);
    const at = (found: Element | undefined) => (found ? order.indexOf(found) : -1);
    const heading = at(findAll(left, Heading)[0]);
    const photo = at(photos[0]);
    const welcome = at(findAll(left, "p").find((p) => keysIn(p).join() === key("supperClub.welcome")));
    expect(heading).toBeGreaterThanOrEqual(0);
    expect(photo).toBeGreaterThan(heading);
    expect(welcome).toBeGreaterThan(photo);
  });
});

describe("AC3 (issue 322) — the five kinds are a numbered list", () => {
  it("AC3: the Card holds its SectionTitle, then one numbered BulletList of the five kinds in order, and no Hint", async () => {
    const [card] = findAll(await leftColumn(), Card);
    expect(card).toBeDefined();
    const inCard = elementsOf(card?.props.children as ReactNode).filter((child) => child.type === SectionTitle || child.type === BulletList);
    expect(inCard.map((child) => (child.type === SectionTitle ? ["SectionTitle", child.props.children] : ["BulletList", child.props]))).toEqual([
      ["SectionTitle", key("supperClub.everyWeek")],
      [
        "BulletList",
        {
          numbered: true,
          items: ["protein", "grain", "veggie", "salad", "soup"].map((kind) => key(`supperClub.item.${kind}`)),
        },
      ],
    ]);
    expect(findAll(card, Hint)).toEqual([]);
  });
});

describe("AC4 (issue 322) — the sample week's five dishes", () => {
  const panelOf = async () => {
    const panels = findAll(await leftColumn(), Panel);
    expect(panels.map((panel) => panel.props.title)).toEqual([key("supperClub.sampleTitle")]);
    return panels[0] as Element;
  };
  const rowsOf = async () => {
    const lists = findAll(await panelOf(), DishRows);
    expect(lists).toHaveLength(1);
    return lists[0]?.props.rows as { kind: string; dishes: { mark?: string; name: string; description?: string }[] }[];
  };

  it("AC4: the Panel holds one Hint, the sample note, then one DishRows, and no BulletList", async () => {
    const panel = await panelOf();
    const inPanel = elementsOf(panel.props.children as ReactNode).filter((child) => child.type === Hint || child.type === DishRows);
    expect(inPanel.map((child) => (child.type === Hint ? ["Hint", keysIn(child)] : ["DishRows"]))).toEqual([["Hint", [key("supperClub.sampleNote")]], ["DishRows"]]);
    expect(findAll(panel, BulletList)).toEqual([]);
  });

  it("AC4: DishRows has five rows whose kinds are the five sample kinds in order", async () => {
    expect((await rowsOf()).map((row) => row.kind)).toEqual(
      ["protein", ...SAMPLE_KINDS].map((kind) => key(`supperClub.sample.${kind}.kind`)),
    );
  });

  it("AC4: rows two to five each hold one dish, its name and description, with no mark", async () => {
    expect((await rowsOf()).slice(1).map((row) => row.dishes)).toEqual(
      SAMPLE_KINDS.map((kind) => [{ name: key(`supperClub.sample.${kind}.name`), description: key(`supperClub.sample.${kind}.description`) }]),
    );
  });

  describe("AC5 (issue 322) — the protein main shows both menus' dishes", () => {
    it("AC5: the first row holds the Herbivore dish, with its description, then the Omnivore dish, with none, each marked", async () => {
      expect((await rowsOf())[0]?.dishes).toEqual([
        {
          mark: key("supperClub.sampleHerbivore"),
          name: key("supperClub.sample.protein.herbivore.name"),
          description: key("supperClub.sample.protein.herbivore.description"),
        },
        { mark: key("supperClub.sampleOmnivore"), name: key("supperClub.sample.protein.omnivore.name") },
      ]);
    });
  });
});

describe("AC6 (issue 322) — the column reads in the mockup's order", () => {
  it("AC6: eyebrow, title, photo, welcome, the jump button, the Card, the Panel, three paragraphs, the pickup line, the contact line", async () => {
    expect(columnOrder((await leftColumn()).props.children as ReactNode)).toEqual([
      `Eyebrow ${key("supperClub.eyebrow")}`,
      `Heading ${key("supperClub.title")}`,
      "Photo",
      `p ${key("supperClub.welcome")}`,
      `Button ${key("supperClub.jump")}`,
      "Card",
      "Panel",
      `p ${key("supperClub.atLaunch")}`,
      `p ${key("supperClub.someWeeks")}`,
      `p ${key("supperClub.signUps")}`,
      `p ${key("supperClub.pickupWhen")} ${key("supperClub.pickupWhere")}`,
      `p ${key("supperClub.contactLead")} ${CONTACT_EMAIL} ${key("supperClub.contactEnd")}`,
    ]);
  });

  it("AC6: the catalog no longer has supperClub.intro or supperClub.team", () => {
    expect(Object.keys(en)).not.toContain("supperClub.intro");
    expect(Object.keys(en)).not.toContain("supperClub.team");
  });
});

describe("AC7 (issue 322) — the jump to the join card", () => {
  it("AC7: the left column's one Button is the secondary jump to #join, inside the one narrow-only element", async () => {
    const left = await leftColumn();
    const narrow = elementsOf(left).filter((child) => String(child.props.className ?? "").split(/\s+/).includes("narrow-only"));
    expect(narrow).toHaveLength(1);
    const buttons = findAll(left, Button);
    expect(buttons.map((button) => ({ kind: button.props.kind, href: button.props.href, text: keysIn(button) }))).toEqual([
      { kind: "secondary", href: "#join", text: [key("supperClub.jump")] },
    ]);
    expect(holds(narrow[0], buttons[0])).toBe(true);
  });

  it('AC7: the right-hand section, the one holding the page\'s card, carries id="join"', async () => {
    const { right } = columnsOf((await render("none")).element);
    expect(right?.props.id).toBe("join");
  });
});

describe("AC8 (issue 322) — the contact line", () => {
  it("AC8: the left column's last paragraph is muted: the lead, one TextLink to mailto: the address, reading the address, then the end", async () => {
    const last = findAll(await leftColumn(), "p").at(-1);
    expect(utilitiesOf(last?.props.className as string | undefined)).toContain("text-ink-muted");
    const parts = (node: ReactNode): unknown[] => {
      if (typeof node === "string") return node.trim() === "" ? [] : [node];
      if (Array.isArray(node)) return node.flatMap((child) => parts(child as ReactNode));
      if (!isValidElement<Record<string, unknown>>(node)) return [];
      if (node.type === TextLink) return [{ link: node.props.href, text: node.props.children }];
      return parts(node.props.children as ReactNode);
    };
    expect(parts(last?.props.children as ReactNode)).toEqual([
      key("supperClub.contactLead"),
      { link: `mailto:${CONTACT_EMAIL}`, text: CONTACT_EMAIL },
      key("supperClub.contactEnd"),
    ]);
  });

  it("AC8: with FARM_CONTACT_EMAIL unset the left column has no contact paragraph: its last paragraph is the pickup line", async () => {
    services.contactEmail = undefined;
    const paragraphs = findAll(await leftColumn(), "p").map((p) => keysIn(p));
    expect(paragraphs.at(-1)).toEqual([key("supperClub.pickupWhen"), key("supperClub.pickupWhere")]);
    expect(paragraphs.filter((keys) => keys.includes(key("supperClub.contactLead")) || keys.includes(key("supperClub.contactEnd")))).toEqual([]);
  });
});
