// Issue 139: the admin's minimal member page, `await AdminMember({ params, searchParams })` with `next/headers` faked
// and the composition root mocked, as app/admin/page.test.ts renders /admin. Who counts as an admin is
// app/session.test.ts's; which subscriptions the page can find is listSubscribers' and refundOwed its
// (src/adapters/signup-contract.ts); which week is the last pickup lastPickup's (src/account-weeks.test.ts). Here each of
// the page's states goes through it once. What the confirm does is ./actions.test.ts's; the badge's words are
// app/subscription-badges.tsx's, so the page is checked by what it hands the badge. The credit line, shown in some
// states and not others, is checked by its catalog line.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { adminMemberPath, adminProductPath } from "@core/admin-paths.js";
import { createTranslator } from "@core/i18n.js";
import type { Role } from "@core/members.js";
import { pickupWeek, weekTitle } from "@core/pickup-week.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { Button } from "../../../../../../components/ui/button";
import { Heading } from "../../../../../../components/ui/heading";
import { SEASON } from "../../../../../account/share-fixture";
import { SUBSCRIPTION_BADGES, SubscriptionStatus } from "../../../../../subscription-badges";
import { emptyRequest } from "../../../../../next-headers-fake";
import { attributesOf, findAll, redirectOf, sentencesOf, textsOf } from "../../../../../screen-test-helpers";
import { SiteHeader } from "../../../../../site-header";
import { holdShare } from "../../../../share-holders-fixture";
import { addSupperClub, pendingSignup } from "../../../../subscribers-fixture";
import { PersonBadge } from "../../../../person-badge";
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
// `notFound` throws as the real one does, so a test can tell it from a redirect and from a page.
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
// The confirm's action, standing in for a server reference: React writes what `$$FORM_ACTION` gives as the form's
// `action`, so the markup names the action the button posts to.
// Issue 291: the page binds the action to its product, so a bound copy keeps the stand-in's `$$FORM_ACTION`.
vi.mock("./actions", () => {
  const formAction = () => ({ name: "$ACTION_ID_cancelForMember", action: "cancelForMember" });
  const action = () => Object.assign(async () => {}, { $$FORM_ACTION: formAction });
  return { cancelForMember: Object.assign(action(), { bind: () => action() }) };
});
// Issue 315: the Employee card's action, the same stand-in.
vi.mock("../../../../members/actions", () => ({
  setEmployeeMark: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_setEmployeeMark", action: "setEmployeeMark" }) }),
}));
/** Issue 315: the props each Badge was rendered with, in order. The real Badge, wrapped in a spy that records its kind. */
const badges = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../../../../../../components/ui/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../../components/ui/badge")>();
  const { createElement: create } = await import("react");
  return {
    ...actual,
    Badge: function SpiedBadge(props: Parameters<typeof actual.Badge>[0]) {
      badges.push(props);
      return create(actual.Badge, props);
    },
  };
});

// Wednesday, February 3, 2027, noon in Cleveland. Upcoming weeks lists from February 7; January 31's pickup has passed.
const NOW = new Date("2027-02-03T17:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const FEB_7 = "2027-02-07";
const ROSA = { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett", phone: "(216) 555-0187" };
const PICKS = ["2 people", "Vegan"];

const t = createTranslator("en");

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  vi.mocked(SiteHeader).mockClear();
  badges.length = 0;
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.useRealTimers();
});

async function signInAs(role: Role): Promise<string> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
  return member.id;
}

/** Rosa with an active subscription paid for January 3; its id. */
const rosa = async (): Promise<string> => {
  const signup = await pendingSignup(services.repo, product, ROSA, PICKS);
  await services.repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, new Date("2026-12-01T17:00:05.000Z"));
  return signup.subscriptionId;
};

/** A week of the subscription's charged and then closed: a week credit. */
const weekCredit = async (subscriptionId: string, weekOf: string): Promise<void> => {
  await services.repo.addLedgerRow(subscriptionId, weekOf, "paid", 5000);
  await services.repo.closePickupWeek(product.id, weekOf, null, new Date(`${weekOf}T16:00:00.000Z`));
};

/** Issue 291: the member page under the product the URL names, the Supper Club unless a test names another. */
const pageOf = (subscription: string, query: { cancel?: string } = {}, productId: string = product.id) =>
  AdminMember({ params: Promise.resolve({ product: productId, subscription }), searchParams: Promise.resolve(query) });

const render = async (subscription: string, query: { cancel?: string } = {}) => {
  const html = renderToStaticMarkup(await pageOf(subscription, query));
  return { html, sentences: sentencesOf(html) };
};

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

/** Each link on the page: where it goes, as a path and query, and its text. */
const linksOf = (html: string): { to: string; text: string }[] =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs = "", inner = ""]) => {
    const url = new URL(attributesOf(`<a${attrs}>`, "a")[0]?.href ?? "", "http://haul.test/admin");
    return { to: `${url.pathname}${url.search}`, text: textsOf(inner).join(" ") };
  });

/** Each form: the action it posts to, its hidden fields, and how many submit buttons it has. */
const formsOf = (html: string) =>
  [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map(([, attrs = "", inner = ""]) => {
    const buttons = attributesOf(inner, "button");
    return {
      action: buttons.find((button) => button.formaction !== undefined)?.formaction ?? attributesOf(`<form${attrs}>`, "form")[0]?.action ?? "",
      hidden: Object.fromEntries(attributesOf(inner, "input").filter((input) => input.type === "hidden").map((input) => [input.name, input.value])),
      submits: buttons.filter((button) => button.type === "submit").length,
    };
  });

/** Issue 315: the forms that post to cancelForMember, the confirm's; the Employee card's form is not one. */
const cancelFormsOf = (html: string) => formsOf(html).filter((found) => found.action === "cancelForMember");

const titleOf = (weekOf: string): string => weekTitle(t, pickupWeek(product, weekOf, null), "en");
/** `text` as sentencesOf reads it: every space collapsed, a non-breaking one (issue 272) included. */
const spaced = (text: string): string => text.replace(/\s+/g, " ");

/** Every element in the tree a page returns, in document order. */
const elementsOf = (node: ReactNode): ReactElement<Record<string, unknown>>[] => {
  if (Array.isArray(node)) return node.flatMap((child) => elementsOf(child as ReactNode));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elementsOf(node.props.children as ReactNode)];
};

/** What the page gives the status badge: the status, the flags beside it, and the words for each. */
/** The words the badge is handed for `status`: the status's own, then Refund owed and Card declined. */
const wordsFor = (status: "active" | "cancelled") => ({
  words: { status: t(SUBSCRIPTION_BADGES[status].key), refundOwed: t("admin.members.refundOwed"), cardDeclined: t("admin.members.cardDeclined") },
});

const statusOf = async (subscription: string, query: { cancel?: string } = {}) =>
  findAll(await pageOf(subscription, query), SubscriptionStatus)[0]?.props;

describe("AC11 (issue 139) — only an admin opens the member page", () => {
  it("AC11: a signed-out visitor is sent to /sign-in", async () => {
    const subscriptionId = await rosa();
    await expect(redirectOf(pageOf(subscriptionId))).resolves.toBe("/sign-in");
  });

  it("AC11: a signed-in member whose role is not admin goes to /", async () => {
    const subscriptionId = await rosa();
    await signInAs("member");
    await expect(redirectOf(pageOf(subscriptionId))).resolves.toBe("/");
  });
});

describe("Interfaces 11 (issue 139) — a subscription the members list does not hold is not found", () => {
  it.each([
    ["an unknown id", async () => "00000000-0000-4000-8000-000000000000"],
    ["a string that isn't a UUID", async () => "not-a-uuid"],
    ["a pending signup", async () => (await pendingSignup(services.repo, product, { email: "wait@example.com" }, PICKS)).subscriptionId],
    [
      "another product's subscription",
      async () => {
        const crate = addSupperClub(services.repo, { name: "Crate" });
        const signup = await pendingSignup(services.repo, crate, { email: "crate@example.com" }, PICKS);
        await services.repo.confirmSignupRows(signup.ledgerId, "PAYMENT_CRATE", signup.amountCents, NOW);
        return signup.subscriptionId;
      },
    ],
  ])("AC11: %s is the not-found page", async (_what, idOf) => {
    await signInAs("admin");
    const subscriptionId = await idOf();
    await expect(notFoundOf(pageOf(subscriptionId))).resolves.toBe(true);
  });
});

describe("AC13 (issue 139) — the page, as it opens", () => {
  it('AC13: the header with Members current, then All members back to the product\'s Members, the heading "Bennett, Rosa" and Active', async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    const element = await pageOf(subscriptionId);
    // Issue 159: the admin links are the header's, so the page names itself to it and draws no nav of its own.
    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-members" }));
    // The header is the faked SiteHeader's <header>, which the page awaits in place.
    expect(
      elementsOf(element)
        .map((node) =>
          node.type === "header"
            ? "header"
            : node.type === "nav"
              ? "nav"
              : node.type === Button && node.props.href === adminProductPath(product.id, "members")
                ? "back"
                : node.type === Heading
                  ? `heading ${String(node.props.children)}`
                  : node.type === SubscriptionStatus
                    ? "status"
                    : null,
        )
        .filter((name) => name !== null),
    ).toEqual(["header", "back", "heading Bennett, Rosa", "status"]);
    expect(await statusOf(subscriptionId)).toMatchObject({ status: "active", ...wordsFor("active") });
  });

  it("AC8: while active, Cancel for this member is a link to the page with ?cancel=1, and there is no cancelForMember form", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    const { html } = await render(subscriptionId);
    expect(linksOf(html).map((link) => link.to)).toContain(`${adminMemberPath(product.id, subscriptionId)}?cancel=1`);
    expect(cancelFormsOf(html)).toEqual([]);
  });
});

describe("AC8, AC13 (issue 139) — the confirm, at ?cancel=1", () => {
  it("AC13: with a paid week to come, the card names the last pickup, the confirm posts the subscription to cancelForMember, and Keep it goes back", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.addLedgerRow(subscriptionId, FEB_7, "paid", 5000);
    const { html, sentences } = await render(subscriptionId, { cancel: "1" });
    expect(sentences.join(" ")).toContain(spaced(titleOf(FEB_7)));
    // The card's heading names the member, first name first. Issue 315: the Employee card's heading is the page's other.
    expect([...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map(([, inner = ""]) => textsOf(inner).join(" ")).filter((heading) => heading.includes("Rosa Bennett"))).toHaveLength(1);
    expect(cancelFormsOf(html)).toEqual([{ action: "cancelForMember", hidden: { subscription: subscriptionId }, submits: 1 }]);
    const links = linksOf(html).map((link) => link.to);
    expect(links).toContain(adminMemberPath(product.id, subscriptionId));
    expect(links).not.toContain(`${adminMemberPath(product.id, subscriptionId)}?cancel=1`);
  });

  it("AC13: with no paid week still to come, the sentence has no last pickup", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    const { html, sentences } = await render(subscriptionId, { cancel: "1" });
    expect(cancelFormsOf(html)).toHaveLength(1);
    // January 3, the one week paid, has passed: the card names no week.
    expect(sentences.join(" ")).not.toContain(spaced(titleOf("2027-01-03")));
  });

  it.each([1, 2])("AC4, AC13: with %i unused week credits, the card shows the credit line, one line whatever the count", async (count) => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    for (const weekOf of ["2027-01-17", "2027-01-24"].slice(0, count)) await weekCredit(subscriptionId, weekOf);
    expect((await render(subscriptionId, { cancel: "1" })).sentences).toContain(t("admin.member.credit"));
  });

  it("AC13: with no week credit, there is no credit line", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    const { html, sentences } = await render(subscriptionId, { cancel: "1" });
    expect(cancelFormsOf(html)).toHaveLength(1);
    expect(sentences).not.toContain(t("admin.member.credit"));
  });
});

describe("AC4, AC9 (issue 139) — a cancelled subscription", () => {
  it("AC4: with a refund owed, the heading's badge reads Cancelled with Refund owed beside it, and there is no cancel button, even at ?cancel=1", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await weekCredit(subscriptionId, "2027-01-24");
    await services.repo.cancelSubscription(subscriptionId, NOW);
    for (const query of [{}, { cancel: "1" }]) {
      const { html } = await render(subscriptionId, query);
      expect(await statusOf(subscriptionId, query)).toMatchObject({ status: "cancelled", refundOwed: true, ...wordsFor("cancelled") });
      expect(linksOf(html).map((link) => link.to)).not.toContain(`${adminMemberPath(product.id, subscriptionId)}?cancel=1`);
      expect(cancelFormsOf(html)).toEqual([]);
    }
  });

  it("AC4: with no week credit, the badge reads Cancelled alone", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.cancelSubscription(subscriptionId, NOW);
    expect(await statusOf(subscriptionId)).toMatchObject({ status: "cancelled", refundOwed: false, ...wordsFor("cancelled") });
  });
});

// Issue 135: which subscriptions carry the flag is listSubscribers' (src/adapters/charge-run-contract.ts); how the badge
// shows it is app/subscription-badges.tsx's. Here the page hands the badge the row's flag.
describe("AC4 (issue 135) — Card declined beside the status", () => {
  it("AC4: an active subscription holding a declined week shows Active, then Card declined beside it", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "declined", 5000);
    expect(await statusOf(subscriptionId)).toMatchObject({ status: "active", cardDeclined: true, ...wordsFor("active") });
  });

  it("AC4: an active subscription with no declined week shows Active alone", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.addLedgerRow(subscriptionId, "2027-01-10", "paid", 5000);
    expect(await statusOf(subscriptionId)).toMatchObject({ status: "active", cardDeclined: false, ...wordsFor("active") });
  });
});

// Issue 291: the page reads its product from the URL through requireAdminProduct: one accepted and one refused case. A
// subscription whose product is not the URL's is the not-found page (Interfaces 11, above).
describe("issue 291 — the member page under its product", () => {
  it("AC5: under another weekly product's id, that product's subscription opens, and the page hands the header that product, Members current", async () => {
    await signInAs("admin");
    const crate = addSupperClub(services.repo, { name: "Crate" });
    const signup = await pendingSignup(services.repo, crate, { email: "crate@example.com", firstName: "Chidi", lastName: "Abara" }, PICKS);
    await services.repo.confirmSignupRows(signup.ledgerId, "PAYMENT_CRATE", signup.amountCents, NOW);

    await expect(notFoundOf(pageOf(signup.subscriptionId, {}, crate.id))).resolves.toBe(false);

    expect(SiteHeader).toHaveBeenCalledWith(expect.objectContaining({ current: "admin-members", product: expect.objectContaining({ id: crate.id }) }));
  });

  it("AC5: All members goes back to the Members page of the product the URL names", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    const { html } = await render(subscriptionId);
    expect(linksOf(html).map((link) => link.to)).toContain(adminProductPath(product.id, "members"));
  });

  it("AC1: under a season's id, a share holder's page opens", async () => {
    await signInAs("admin");
    const season = services.repo.addProduct(SEASON);
    const { subscriptionId } = await holdShare(services.repo, season, { email: "shari@example.com", firstName: "Shari", lastName: "Holder" });
    await expect(notFoundOf(pageOf(subscriptionId, {}, season.id))).resolves.toBe(false);
  });
});

// Issue 315: the Employee card and the Employee badge on a subscriber's page. What the card shows for each person is
// app/admin/employee-mark.test.ts's and the badge's rule PersonBadge's; here the page hands them this row's member.
describe("AC6 (issue 315) — the subscriber's page holds the Employee card", () => {
  /** The forms that post to setEmployeeMark: the Employee card's. */
  const employeeFormsOf = (html: string) => formsOf(html).filter((found) => found.action === "setEmployeeMark");

  const rosaId = async (): Promise<string> => (await services.repo.findMemberByEmail(ROSA.email))?.id ?? "no member";

  it('AC6: an active subscription\'s page holds one card, whose form posts setEmployeeMark with the row\'s member, employee "1" and the subscription', async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    expect(employeeFormsOf((await render(subscriptionId)).html)).toEqual([
      { action: "setEmployeeMark", hidden: { member: await rosaId(), employee: "1", product: product.id, subscription: subscriptionId }, submits: 1 },
    ]);
  });

  it("AC6: a cancelled subscription's page holds it too", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.cancelSubscription(subscriptionId, NOW);
    expect(employeeFormsOf((await render(subscriptionId)).html)).toEqual([
      { action: "setEmployeeMark", hidden: { member: await rosaId(), employee: "1", product: product.id, subscription: subscriptionId }, submits: 1 },
    ]);
  });

  it('AC6: for a marked member the card\'s form posts employee "0"', async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.setEmployee(await rosaId(), true);
    expect(employeeFormsOf((await render(subscriptionId)).html)).toEqual([
      { action: "setEmployeeMark", hidden: { member: await rosaId(), employee: "0", product: product.id, subscription: subscriptionId }, submits: 1 },
    ]);
  });
});

describe("AC11 (issue 315) — the Employee badge on the subscriber's page", () => {
  const employeeBadges = () => badges.filter((badge) => badge.kind === "employee");

  it("AC11: a marked member's page shows one employee badge", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.setEmployee((await services.repo.findMemberByEmail(ROSA.email))?.id ?? "no member", true);
    await render(subscriptionId);
    expect(employeeBadges()).toHaveLength(1);
  });

  it("AC11: an unmarked member's page shows none", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await render(subscriptionId);
    expect(employeeBadges()).toEqual([]);
  });
});

// Issue 375, AC2: the heading draws PersonBadge where the Employee badge was, beside the level 1 heading, handed the row's
// person and both words. Which badge a person gets is personBadge's (src/members.test.ts), what each looks like
// PersonBadge's (app/admin/person-badge.test.ts). Read as the tree the page returns.
describe("AC2 (issue 375) — the heading draws PersonBadge", () => {
  /** `node`'s direct children, arrays and fragments flattened. */
  const childrenOf = (node: ReactNode): ReactNode[] =>
    Array.isArray(node) ? node.flatMap((child) => childrenOf(child as ReactNode)) : [node];

  /** The PersonBadge elements among the direct children of the element that holds the level 1 Heading. */
  const besideHeading = (tree: ReactNode) => {
    const rows = elementsOf(tree).filter((element) =>
      childrenOf(element.props.children as ReactNode).some((child) => isValidElement<{ level?: number }>(child) && child.type === Heading && child.props.level === undefined),
    );
    expect(rows).toHaveLength(1);
    return childrenOf(rows[0]?.props.children as ReactNode).filter((child): child is ReactElement<Record<string, unknown>> => isValidElement(child) && child.type === PersonBadge);
  };

  it("AC2: a marked member's subscription page draws one PersonBadge beside the heading, handed the row's person and both words", async () => {
    await signInAs("admin");
    const subscriptionId = await rosa();
    await services.repo.setEmployee((await services.repo.findMemberByEmail(ROSA.email))?.id ?? "no member", true);
    const tree = await pageOf(subscriptionId);
    expect(findAll(tree, PersonBadge)).toHaveLength(1);
    expect(besideHeading(tree).map((badge) => ({ person: badge.props.person, words: badge.props.words }))).toEqual([
      { person: expect.objectContaining({ employee: true, role: "member" }), words: { admin: t("admin.member.adminBadge"), employee: t("admin.member.employeeBadge") } },
    ]);
  });
});
