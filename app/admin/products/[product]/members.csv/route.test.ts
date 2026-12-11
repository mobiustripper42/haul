// Issue 59, AC1 and AC8–AC11 at the route: `GET` with `next/headers` faked and the composition root
// mocked, as app/admin/page.test.ts renders the page. The columns' and cells' own rules are proved on
// `subscribersCsv` in src/member-export.test.ts; these prove the route gives it what the product and
// the repository hold. A third option type adding a column is `subscribersCsv`'s (AC9 there), not asked again here.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { parseCsv } from "@core/member-export-test-helpers.js";
import type { Role } from "@core/members.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "@core/products.js";
import { signSession } from "@core/sign-in/session.js";
import { SEASON } from "../../../../account/share-fixture";
import { emptyRequest } from "../../../../next-headers-fake";
import { redirectOf } from "../../../../screen-test-helpers";
import { cancelledShare, holdShare, pendingShare } from "../../../share-holders-fixture";
import { activeSubscriber, addSupperClub, MENUS, pendingSignup, SIZES } from "../../../subscribers-fixture";
import { GET } from "./route";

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
    throw new Error("the spreadsheet has no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));

type Get = (request: Request, context: { params: Promise<{ product: string }> }) => Promise<Response>;
/** Issue 291: the spreadsheet of the product the URL names, /admin/products/<id>/members.csv. */
const getFor = (productId: string, query = ""): Promise<Response> =>
  (GET as unknown as Get)(new Request(`http://localhost/admin/products/${productId}/members.csv${query}`), { params: Promise.resolve({ product: productId }) });
/** The Supper Club's spreadsheet. */
const get = async (query = ""): Promise<Response> => getFor((await services.repo.findProductByName(SUPPER_CLUB_PRODUCT_NAME))?.id ?? "no supper club", query);

/** True when the route was Next's not-found. */
const notFoundOf = async (pending: Promise<unknown>): Promise<boolean> => {
  try {
    await pending;
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) return true;
    throw e;
  }
  return false;
};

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

// Issue 291: the route reads its product from the URL, through requireAdminProduct: one accepted and one refused case.
describe("issue 291 — the spreadsheet under its product", () => {
  beforeEach(async () => {
    await signInAs("admin");
  });

  it("AC5: for a weekly product's id it holds that product's active subscriptions, not the Supper Club's", async () => {
    const supperClub = addSupperClub(services.repo);
    const lunch = addSupperClub(services.repo, { name: "Lunch Club" });
    await activeSubscriber(services.repo, supperClub, { email: "ada@example.com", firstName: "Ada", lastName: "Okafor" }, ["2 people", "Vegan"]);
    await activeSubscriber(services.repo, lunch, { email: "tam@example.com", firstName: "Tam", lastName: "Nguyen" }, ["2 people", "Vegan"]);

    const [, ...rows] = parseCsv(await (await getFor(lunch.id)).text());

    expect(rows.map((row) => row[2])).toEqual(["tam@example.com"]);
  });

  it("AC1: a season's id answers 200 with its spreadsheet", async () => {
    addSupperClub(services.repo);
    const season = services.repo.addProduct(SEASON);
    await expect(notFoundOf(getFor(season.id))).resolves.toBe(false);
    expect((await getFor(season.id)).status).toBe(200);
  });
});

// Issue 292: a season's spreadsheet. The header and filename rules are subscribersCsv's and membersCsvFilename's
// (src/member-export.test.ts), who holds a share activeSubscribers' (src/member-list.test.ts); here the route gives them the
// season, one case each.
describe("issue 292 — a season's spreadsheet", () => {
  const ROSA = { email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett", phone: "216-555-0187" };
  const CHIDI = { email: "chidi@example.com", firstName: "Chidi", lastName: "Abara", phone: "216-555-0142" };
  const MARCO = { email: "marco@example.com", firstName: "Marco", lastName: "Castillo" };
  const WAIT = { email: "wait@example.com", firstName: "Wait", lastName: "Aaron" };

  /** The season's spreadsheet; a 404 fails the test as an assertion, so it reads as the route refusing the season. */
  const seasonCsv = async (seasonId: string): Promise<Response> => {
    try {
      return await getFor(seasonId);
    } catch (e) {
      if ((e as { notFound?: unknown } | null)?.notFound === true) expect.fail("the season's spreadsheet answered 404");
      throw e;
    }
  };

  it("AC1: under a season's id, a signed-in member whose role is not admin goes to /", async () => {
    await signInAs("member");
    const season = services.repo.addProduct(SEASON);
    await expect(redirectOf(getFor(season.id))).resolves.toBe("/");
  });

  it("AC6: it holds the active holders in name order, a cancelled share and a pending signup left out, with Share size and Bought for the date", async () => {
    await signInAs("admin");
    const season = services.repo.addProduct(SEASON);
    await holdShare(services.repo, season, ROSA, { size: "Half share", paidAt: new Date("2026-11-20T17:00:00.000Z") });
    await holdShare(services.repo, season, CHIDI, { paidAt: new Date("2026-11-21T17:00:00.000Z") });
    await cancelledShare(services.repo, season, MARCO);
    await pendingShare(services.repo, season, WAIT);

    expect(parseCsv(await (await seasonCsv(season.id)).text())).toEqual([
      ["Last name", "First name", "Email", "Phone", "Share size", "Bought"],
      ["Abara", "Chidi", "chidi@example.com", "216-555-0142", "Full share", "2026-11-21"],
      ["Bennett", "Rosa", "rosa@example.com", "216-555-0187", "Half share", "2026-11-20"],
    ]);
  });

  it("AC6: its filename comes from the season's name", async () => {
    await signInAs("admin");
    const season = services.repo.addProduct({ ...SEASON, name: "Summer CSA 2027" });
    expect((await seasonCsv(season.id)).headers.get("content-disposition")).toBe('attachment; filename="summer-csa-2027-members.csv"');
  });

  it("AC6, AC9: the Supper Club's file keeps supper-club-members.csv", async () => {
    await signInAs("admin");
    addSupperClub(services.repo);
    expect((await get()).headers.get("content-disposition")).toBe('attachment; filename="supper-club-members.csv"');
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
