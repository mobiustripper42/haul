// Issue 142: the skips download at the route, with `next/headers` faked and the composition root mocked, as
// app/admin/products/[product]/members.csv/route.test.ts calls its route. The response's headers are `csvResponse`'s
// (app/admin/csv-response.test.ts) and the CSV's rules `skipsCsv`'s (src/week-lists.test.ts): this checks the
// filename and the body, for one offered and one fallen-back week.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { parseCsv } from "@core/member-export-test-helpers.js";
import type { ProductWithOptions } from "@core/products.js";
import { SEASON } from "../../../../../account/share-fixture";
import { emptyRequest } from "../../../../../next-headers-fake";
import { redirectOf } from "../../../../../screen-test-helpers";
import { addSupperClub, MENUS, SIZES } from "../../../../subscribers-fixture";
import { CHIDI, FEB_14, FEB_7, fourMembers, NOW, signInAs, subscribe, TAM } from "../lists-fixture";
import { GET } from "./route";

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
    throw new Error("the skips have no reason to send email");
  },
  getSessionSecret: () => services.secret,
}));

let product: ProductWithOptions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
  product = addSupperClub(services.repo);
});

afterEach(() => {
  vi.useRealTimers();
});

type Get = (request: Request, context: { params: Promise<{ product: string }> }) => Promise<Response>;
/** Issue 291: the download of the product the URL names, /admin/products/<id>/lists/skips.csv. */
const getFor = (productId: string, query = ""): Promise<Response> =>
  (GET as unknown as Get)(new Request(`http://localhost/admin/products/${productId}/lists/skips.csv${query}`), { params: Promise.resolve({ product: productId }) });
/** The Supper Club's download. */
const get = (query = ""): Promise<Response> => getFor(product.id, query);

const filenameOf = (response: Response): string | undefined => /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];

const HEADER = ["Last name", "First name", "Email", "Phone", SIZES.name, MENUS.name];

describe("AC8 — only an admin", () => {
  it("AC8: a signed-out visitor goes to /sign-in", async () => {
    await expect(redirectOf(get(`?week=${FEB_14}`))).resolves.toBe("/sign-in");
  });

  it("AC8: a signed-in member whose role is not admin goes to /", async () => {
    await signInAs(services.repo, request.current, services.secret, "member");
    await expect(redirectOf(get(`?week=${FEB_14}`))).resolves.toBe("/");
  });
});

describe("AC6 — the skips CSV", () => {
  beforeEach(async () => {
    await signInAs(services.repo, request.current, services.secret, "admin");
    const { chidi } = await fourMembers(services.repo, product);
    // Chidi skips the first upcoming week, Lan February 14 (fourMembers): each week has its own skip.
    expect(await services.repo.skipWeek(chidi.subscriptionId, FEB_7)).toBe(true);
  });

  it("AC6: ?week= names the week: its skips, as supper-club-skips-{week}.csv", async () => {
    const response = await get(`?week=${FEB_14}`);
    expect(filenameOf(response)).toBe("supper-club-skips-2027-02-14.csv");
    expect(parseCsv(await response.text())).toEqual([HEADER, ["Nguyen", "Lan", "lan@example.com", "216-555-0101", "2 people", "Standard"]]);
  });

  // Issue 222: the Phone cell is memberCells' (src/member-export.test.ts); one formatted case through the route.
  it("AC5 (issue 222): a skip whose stored phone is 2165551234 has (216) 555-1234 in its Phone cell", async () => {
    const tam = await subscribe(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Okafor", phone: "2165551234" }, ["2 people", "Standard"]);
    expect(await services.repo.skipWeek(tam.subscriptionId, FEB_14)).toBe(true);
    const rows = parseCsv(await (await get(`?week=${FEB_14}`)).text());
    expect(rows.find((record) => record[2] === "tam@example.com")?.[3]).toBe("(216) 555-1234");
  });

  it("AC8: a week the select does not offer falls back to the first upcoming week's", async () => {
    const response = await get("?week=2027-02-13");
    expect(filenameOf(response)).toBe("supper-club-skips-2027-02-07.csv");
    // The header row is the test above's.
    expect(parseCsv(await response.text()).slice(1)).toEqual([[CHIDI.lastName, CHIDI.firstName, CHIDI.email, CHIDI.phone, "3–4 people", "Standard"]]);
  });
});

// Issue 291: the route reads its product from the URL through requireAdminProduct: one accepted and one refused case.
describe("issue 291 — the skips under their product", () => {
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

  beforeEach(async () => {
    await signInAs(services.repo, request.current, services.secret, "admin");
    await fourMembers(services.repo, product);
  });

  it("AC5: for another weekly product's id it is that product's skips: Tam's, not Lan's", async () => {
    const lunch = addSupperClub(services.repo, { name: "Lunch Club" });
    const tam = await subscribe(services.repo, lunch, TAM, ["2 people", "Vegan"]);
    expect(await services.repo.skipWeek(tam.subscriptionId, FEB_14)).toBe(true);
    const rows = parseCsv(await (await getFor(lunch.id, `?week=${FEB_14}`)).text()).slice(1);
    expect(rows.map((row) => row[2])).toEqual([TAM.email]);
  });

  it("AC7: a season's id answers 404, before a skip is read", async () => {
    const season = services.repo.addProduct(SEASON);
    const skips = vi.spyOn(services.repo, "listWeekBoxes");
    await expect(notFoundOf(getFor(season.id, `?week=${FEB_14}`))).resolves.toBe(true);
    expect(skips).not.toHaveBeenCalled();
  });
});

// Issue 340, AC3: the download records the admin's own export event: the file, and the week's skips as rows, the
// header not among them.
describe("AC3 (issue 340) — the download is recorded", () => {
  it("AC3: an admin's download records exactly one export event, keyed and acted by the admin, with the filename it sent and the week's two skips as rows", async () => {
    await signInAs(services.repo, request.current, services.secret, "admin");
    const [admin] = await services.repo.listAdmins();
    if (!admin) throw new Error("no admin signed in");
    await fourMembers(services.repo, product);
    const tam = await subscribe(services.repo, product, { email: "tam@example.com", firstName: "Tam", lastName: "Okafor", phone: "2165551234" }, ["2 people", "Standard"]);
    expect(await services.repo.skipWeek(tam.subscriptionId, FEB_14)).toBe(true);

    // February 14: Lan's skip (fourMembers) and Tam's.
    const response = await get(`?week=${FEB_14}`);

    expect(services.repo.events()).toEqual([
      { kind: "export", memberId: admin.id, detail: { file: filenameOf(response), rows: 2 }, actor: { member: admin.id } },
    ]);
  });
});
