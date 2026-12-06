// Issue 59, AC1 and AC8–AC11 at the route: `GET` with `next/headers` faked and the composition root
// mocked, as app/admin/page.test.ts renders the page. The columns' and cells' own rules are proved on
// `subscribersCsv` in src/member-export.test.ts; these prove the route gives it what the product and
// the repository hold. A third option type adding a column is `subscribersCsv`'s (AC9 there), not asked again here.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { parseCsv } from "@core/member-export-test-helpers.js";
import type { Role } from "@core/members.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../next-headers-fake";
import { redirectOf } from "../../screen-test-helpers";
import { activeSubscriber, addSupperClub, MENUS, pendingSignup, SIZES } from "../subscribers-fixture";
import { GET } from "./route";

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
    throw new Error("the spreadsheet has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));

const get = (query = ""): Promise<Response> => (GET as (request: Request) => Promise<Response>)(new Request(`http://localhost/admin/members.csv${query}`));

async function signInAs(role: Role): Promise<void> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt }, services.secret);
}

const HEADER = ["Last name", "First name", "Email", "Phone", "How many people", "Which menu", "Joined"];

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
});

describe("AC1 — the spreadsheet is the admin's", () => {
  it("AC1: signed out, it redirects to /sign-in", async () => {
    await expect(redirectOf(get())).resolves.toBe("/sign-in");
  });

  it("AC1: a signed-in member whose role is not admin goes to /", async () => {
    await signInAs("member");
    await expect(redirectOf(get())).resolves.toBe("/");
  });

  it("AC1: a member's request is turned away before a row is read", async () => {
    await signInAs("member");
    const list = vi.spyOn(services.repo, "listSubscribers");
    await redirectOf(get());
    expect(list).not.toHaveBeenCalled();
  });
});

describe("AC8 — Download spreadsheet", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  it("AC8: the response is text/csv with an attachment filename", async () => {
    addSupperClub(services.repo);
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/csv\b/);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment;\s*filename=.+\.csv/);
  });

  it("AC8: it holds every active subscription in last-name order then first-name, and no pending one", async () => {
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "ada@example.com", firstName: "Ada", lastName: "Okafor" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Nguyen" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, product, { email: "lan@example.com", firstName: "Lan", lastName: "Nguyen" }, ["2 people", "Vegan"]);
    await pendingSignup(services.repo, product, { email: "wait@example.com", firstName: "Wait", lastName: "Abara" }, ["2 people", "Vegan"]);

    const [, ...rows] = parseCsv(await (await get()).text());

    expect(rows.map((row) => row[2])).toEqual(["lan@example.com", "tam@example.com", "ada@example.com"]);
  });

  it("AC8: what the screen is searching or sorting by changes nothing, even if it reaches the URL", async () => {
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "ada@example.com", firstName: "Ada", lastName: "Okafor" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Nguyen" }, ["2 people", "Vegan"]);

    const [, ...rows] = parseCsv(await (await get("?q=okafor&sort=joined&direction=desc")).text());

    expect(rows.map((row) => row[2])).toEqual(["tam@example.com", "ada@example.com"]);
  });
});

// Issue 139: listSubscribers gives cancelled subscriptions too; the spreadsheet keeps the active ones. One case here.
describe("AC9 (issue 139) — the spreadsheet keeps active subscriptions only", () => {
  it("AC9: a cancelled subscription is left out, and the active one stays", async () => {
    await signInAs("admin");
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "ada@example.com", firstName: "Ada", lastName: "Okafor" }, ["2 people", "Vegan"]);
    const tam = await pendingSignup(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Nguyen" }, ["2 people", "Vegan"]);
    await services.repo.confirmSignupRows(tam.ledgerId, `PAYMENT_${tam.ledgerId}`, tam.amountCents, new Date("2026-12-01T17:00:00.000Z"));
    await services.repo.cancelSubscription(tam.subscriptionId, new Date("2027-02-03T17:00:00.000Z"));

    const [, ...rows] = parseCsv(await (await get()).text());

    expect(rows.map((row) => row[2])).toEqual(["ada@example.com"]);
  });
});

describe("AC9 — the columns come from the product", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  it("AC9: one row reads Last name, First name, Email, Phone, each option in its type's column, Joined", async () => {
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett", phone: "216-555-0187" }, ["2 people", "Vegan"]);

    expect(parseCsv(await (await get()).text())).toEqual([HEADER, ["Bennett", "Rosa", "rosa@example.com", "216-555-0187", "2 people", "Vegan", "2026-12-01"]]);
  });

  it("AC9: with no active subscription the file is the header row alone", async () => {
    addSupperClub(services.repo);
    // One row: the header, which the test above holds.
    expect(parseCsv(await (await get()).text())).toHaveLength(1);
  });

  it("AC9: the columns follow the option types' positions, not their names", async () => {
    addSupperClub(services.repo, { optionTypes: [{ ...MENUS, position: 1 }, { ...SIZES, position: 2 }] });
    expect(parseCsv(await (await get()).text())[0]?.slice(4, 6)).toEqual([MENUS.name, SIZES.name]);
  });
});

describe("AC11 — Joined in the spreadsheet", () => {
  it("AC11: a payment at 22:30 on December 1 in Cleveland, already December 2 in UTC, is joined 2026-12-01", async () => {
    await signInAs("admin");
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett" }, ["2 people", "Vegan"], new Date("2026-12-02T03:30:00.000Z"));

    const [, row] = parseCsv(await (await get()).text());

    expect(row?.at(-1)).toBe("2026-12-01");
  });
});

// Issue 340, AC3: every download records the admin's own export event: the file, and the rows handed to the CSV builder,
// the header not among them. Its Postgres row is db/audit-events.test.ts's.
describe("AC3 (issue 340) — the download is recorded", () => {
  it("AC3: an admin's download records exactly one export event, keyed and acted by the admin, with the filename it sent and its three active subscriptions as rows", async () => {
    await signInAs("admin");
    const [admin] = await services.repo.listAdmins();
    if (!admin) throw new Error("no admin signed in");
    const product = addSupperClub(services.repo);
    await activeSubscriber(services.repo, product, { email: "ada@example.com", firstName: "Ada", lastName: "Okafor" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Nguyen" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, product, { email: "lan@example.com", firstName: "Lan", lastName: "Nguyen" }, ["2 people", "Vegan"]);
    await pendingSignup(services.repo, product, { email: "wait@example.com", firstName: "Wait", lastName: "Abara" }, ["2 people", "Vegan"]);

    const response = await get();

    const file = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];
    expect(services.repo.events()).toEqual([{ kind: "export", memberId: admin.id, detail: { file, rows: 3 }, actor: { member: admin.id } }]);
  });
});
