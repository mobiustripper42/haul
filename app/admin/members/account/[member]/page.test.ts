// Issue 315, AC4: any member's admin page, `await AdminAccount({ params })` with `next/headers` faked and the composition
// root mocked, as app/admin/members/[subscription]/page.test.ts renders a subscriber's page. Who counts as an admin is
// app/session.test.ts's; the page's address is adminAccountPath's (app/paths.test.ts); what the Employee card shows for
// each person is app/admin/employee-mark.test.ts's and the badge's rule PersonBadge's (app/admin/person-badge.test.ts).
// Here the page hands them this member, and holds its own parts: the back link, the name and the unconfirmed badge.
// `Badge` is the real one wrapped in a spy, so the markup is what it writes and the spy records the kind it was given.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { createTranslator } from "@core/i18n.js";
import { subscriberName } from "@core/member-list.js";
import type { Member, Role } from "@core/members.js";
import type { ProductWithOptions } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../../../next-headers-fake";
import { Heading } from "../../../../../components/ui/heading";
import { attributesOf, findAll, redirectOf, textsOf } from "../../../../screen-test-helpers";
import { PersonBadge } from "../../../person-badge";
import { addSupperClub, pendingSignup } from "../../../subscribers-fixture";
import AdminAccount from "./page";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
// `notFound` throws as the real one does, so a test can tell it from a redirect and from a page.
vi.mock("next/navigation", async () => ({
  redirect: (await import("../../../../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("the admin account page has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));
vi.mock("../../../../site-header", () => ({ SiteHeader: vi.fn(async () => createElement("header", null, "the header")) }));
// The Employee card's action, standing in for a server reference: React writes what `$$FORM_ACTION` gives as the form's
// `action`, so the markup names the action the button posts to.
vi.mock("../../actions", () => ({
  setEmployeeMark: Object.assign(async () => {}, { $$FORM_ACTION: () => ({ name: "$ACTION_ID_setEmployeeMark", action: "setEmployeeMark" }) }),
}));
/** The props each Badge was rendered with, in order. */
const badges = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../../../../../components/ui/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../components/ui/badge")>();
  const { createElement: create } = await import("react");
  return {
    ...actual,
    Badge: function SpiedBadge(props: Parameters<typeof actual.Badge>[0]) {
      badges.push(props);
      return create(actual.Badge, props);
    },
  };
});

const DAY = 24 * 60 * 60_000;
const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";

let product: ProductWithOptions;

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  badges.length = 0;
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function signInAs(role: Role): Promise<Member> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
  return member;
}

/** Eric, who made an account and has no subscription. */
const eric = (): Promise<Member> =>
  services.repo.saveAccount({ email: "eric@example.com", firstName: "Eric", lastName: "Moss", phone: "2165550101", language: "en" });

const pageOf = (member: string) => AdminAccount({ params: Promise.resolve({ member }) });
const render = async (member: string): Promise<string> => renderToStaticMarkup(await pageOf(member));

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

/** Each link's href. */
const hrefsOf = (html: string): string[] => attributesOf(html, "a").map((a) => a.href ?? "");

/** The text of each level 1 heading. */
const titlesOf = (html: string): string[] => [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map(([, inner = ""]) => textsOf(inner).join(" "));

/** The forms that post to setEmployeeMark: the Employee card's, with their hidden fields. */
const employeeFormsOf = (html: string) =>
  [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)]
    .map(([, attrs = "", inner = ""]) => ({
      action: attributesOf(inner, "button").find((button) => button.formaction !== undefined)?.formaction ?? attributesOf(`<form${attrs}>`, "form")[0]?.action ?? "",
      hidden: Object.fromEntries(attributesOf(inner, "input").filter((input) => input.type === "hidden").map((input) => [input.name, input.value])),
    }))
    .filter((found) => found.action === "setEmployeeMark");

const kindsOf = (): unknown[] => badges.map((badge) => badge.kind);

describe("AC4 (issue 315) — only an admin opens a member's admin page", () => {
  it("AC4: a signed-out visitor is sent to /sign-in", async () => {
    const member = await eric();
    await expect(redirectOf(pageOf(member.id))).resolves.toBe("/sign-in");
  });

  it("AC4: a signed-in member whose role is not admin goes to /", async () => {
    const member = await eric();
    await signInAs("member");
    await expect(redirectOf(pageOf(member.id))).resolves.toBe("/");
  });
});

describe("AC4 (issue 315) — an id that is no member is not found", () => {
  it.each([
    ["an unknown id", UNKNOWN_UUID],
    ["a string that isn't a UUID", "not-a-uuid"],
  ])("AC4: %s is the not-found page", async (_what, id) => {
    await signInAs("admin");
    await expect(notFoundOf(pageOf(id))).resolves.toBe(true);
  });
});

describe("AC4 (issue 315) — the page", () => {
  it("AC4: a member with no subscription: the back link to /admin, their name as the heading, and the Employee card with no subscription field", async () => {
    await signInAs("admin");
    const member = await eric();
    const html = await render(member.id);
    expect(hrefsOf(html)).toContain("/admin");
    expect(titlesOf(html)).toEqual([subscriberName(member)]);
    expect(employeeFormsOf(html)).toEqual([{ action: "setEmployeeMark", hidden: { member: member.id, employee: "1" } }]);
  });

  it("AC4: an unconfirmed email carries the unconfirmed badge", async () => {
    await signInAs("admin");
    const member = await eric();
    await render(member.id);
    expect(kindsOf()).toContain("unconfirmed");
  });

  it("AC4: a confirmed email carries none", async () => {
    await signInAs("admin");
    const member = await eric();
    await services.repo.confirmMemberEmail(member.id, new Date("2026-12-01T17:00:00.000Z"));
    const html = await render(member.id);
    expect(titlesOf(html)).toEqual([subscriberName(member)]);
    expect(kindsOf()).not.toContain("unconfirmed");
  });

  it("AC4: a member who holds a subscription has the page too, with the card for them", async () => {
    await signInAs("admin");
    const signup = await pendingSignup(services.repo, product, { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett" }, ["2 people", "Vegan"]);
    await services.repo.confirmSignupRows(signup.ledgerId, `PAYMENT_${signup.ledgerId}`, signup.amountCents, new Date("2026-12-01T17:00:05.000Z"));
    const rosa = await services.repo.findMemberByEmail("rosa@example.com");
    if (!rosa) throw new Error("Rosa's signup made no member");
    const html = await render(rosa.id);
    expect(titlesOf(html)).toEqual([subscriberName(rosa)]);
    expect(employeeFormsOf(html)).toEqual([{ action: "setEmployeeMark", hidden: { member: rosa.id, employee: "1" } }]);
  });

  it('AC4: for a marked member the card\'s form posts employee "0"', async () => {
    await signInAs("admin");
    const member = await eric();
    await services.repo.setEmployee(member.id, true);
    expect(employeeFormsOf(await render(member.id))).toEqual([{ action: "setEmployeeMark", hidden: { member: member.id, employee: "0" } }]);
  });

  it("AC4: for an admin the card has no form", async () => {
    await signInAs("admin");
    const michael = await services.repo.createMember({ email: "michael@example.com", role: "admin" });
    const html = await render(michael.id);
    expect(titlesOf(html)).toHaveLength(1);
    expect(employeeFormsOf(html)).toEqual([]);
  });
});

describe("AC11 (issue 315) — the Employee badge on the account page", () => {
  it("AC11: a marked member's page shows one employee badge", async () => {
    await signInAs("admin");
    const member = await eric();
    await services.repo.setEmployee(member.id, true);
    await render(member.id);
    expect(kindsOf().filter((kind) => kind === "employee")).toHaveLength(1);
  });

  it("AC11: an unmarked member's page shows none", async () => {
    await signInAs("admin");
    const member = await eric();
    const html = await render(member.id);
    expect(titlesOf(html)).toEqual([subscriberName(member)]);
    expect(kindsOf()).not.toContain("employee");
  });
});

// Issue 375, AC2: the page draws PersonBadge where the Employee badge was, beside the level 1 heading, handed the member and
// both words. Which badge a person gets is personBadge's (src/members.test.ts), what each looks like PersonBadge's
// (app/admin/person-badge.test.ts). Read as the tree the page returns.
describe("AC2 (issue 375) — the page draws PersonBadge", () => {
  const t = createTranslator("en");

  /** Every element under `node`, outermost first. */
  const elementsIn = (node: ReactNode): ReactElement<Record<string, unknown>>[] =>
    Array.isArray(node)
      ? node.flatMap((child) => elementsIn(child as ReactNode))
      : isValidElement<Record<string, unknown>>(node)
        ? [node, ...elementsIn(node.props.children as ReactNode)]
        : [];
  /** `node`'s direct children, arrays flattened. */
  const childrenOf = (node: ReactNode): ReactNode[] => (Array.isArray(node) ? node.flatMap((child) => childrenOf(child as ReactNode)) : [node]);

  /** The PersonBadge elements among the direct children of the element that holds the level 1 Heading. */
  const besideHeading = (tree: ReactNode) => {
    const rows = elementsIn(tree).filter((element) =>
      childrenOf(element.props.children as ReactNode).some((child) => isValidElement<{ level?: number }>(child) && child.type === Heading && child.props.level === undefined),
    );
    expect(rows).toHaveLength(1);
    return childrenOf(rows[0]?.props.children as ReactNode).filter((child): child is ReactElement<Record<string, unknown>> => isValidElement(child) && child.type === PersonBadge);
  };

  it("AC2: a marked member's page draws one PersonBadge beside the heading, handed the member and both words", async () => {
    await signInAs("admin");
    const member = await eric();
    await services.repo.setEmployee(member.id, true);
    const tree = await pageOf(member.id);
    expect(findAll(tree, PersonBadge)).toHaveLength(1);
    expect(besideHeading(tree).map((badge) => ({ person: badge.props.person, words: badge.props.words }))).toEqual([
      { person: expect.objectContaining({ employee: true, role: "member" }), words: { admin: t("admin.member.adminBadge"), employee: t("admin.member.employeeBadge") } },
    ]);
  });
});
