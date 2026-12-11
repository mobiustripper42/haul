// Issue 142: the pick-list download at the route, with `next/headers` faked and the composition root mocked, as
// app/admin/products/[product]/members.csv/route.test.ts calls its route. The response's headers are `csvResponse`'s
// (app/admin/csv-response.test.ts) and the CSV's rules `pickListCsv`'s (src/week-lists.test.ts): this checks the
// filename and the body, for one offered and one fallen-back week.
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { parseCsv } from "@core/member-export-test-helpers.js";
import type { ProductWithOptions } from "@core/products.js";
import { SEASON } from "../../../../../account/share-fixture";
import { emptyRequest } from "../../../../../next-headers-fake";
import { redirectOf } from "../../../../../screen-test-helpers";
import { addSupperClub, MENUS, SIZES } from "../../../../subscribers-fixture";
import { FEB_14, fourMembers, NOW, signInAs, subscribe, TAM } from "../lists-fixture";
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
    throw new Error("the pick list has no reason to send email");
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
/** Issue 291: the download of the product the URL names, /admin/products/<id>/lists/pick-list.csv. */
const getFor = (productId: string, query = ""): Promise<Response> =>
  (GET as unknown as Get)(new Request(`http://localhost/admin/products/${productId}/lists/pick-list.csv${query}`), { params: Promise.resolve({ product: productId }) });
/** The Supper Club's download. */
const get = (query = ""): Promise<Response> => getFor(product.id, query);

const filenameOf = (response: Response): string | undefined => /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];

const HEADER = [SIZES.name, MENUS.name, "Meals"];

describe("AC8 — only an admin", () => {
  it("AC8: a signed-out visitor goes to /sign-in", async () => {
    await expect(redirectOf(get(`?week=${FEB_14}`))).resolves.toBe("/sign-in");
  });

  it("AC8: a signed-in member whose role is not admin goes to /", async () => {
    await signInAs(services.repo, request.current, services.secret, "member");
    await expect(redirectOf(get(`?week=${FEB_14}`))).resolves.toBe("/");
  });
});

describe("AC5 — the pick-list CSV", () => {
  beforeEach(async () => {
    await signInAs(services.repo, request.current, services.secret, "admin");
    await fourMembers(services.repo, product);
  });

  it("AC5: ?week= names the week: its pick list, as supper-club-pick-list-{week}.csv", async () => {
    const response = await get(`?week=${FEB_14}`);
    expect(filenameOf(response)).toBe("supper-club-pick-list-2027-02-14.csv");
    expect(parseCsv(await response.text())).toEqual([
      HEADER,
      ["3–4 people", "Standard", "2"],
      ["3–4 people", "Vegan", "0"],
      ["2 people", "Standard", "0"],
      ["2 people", "Vegan", "1"],
      ["Meals to make", "", "3"],
    ]);
  });

  it("AC8: with no week named it is the first upcoming week's", async () => {
    const response = await get();
    expect(filenameOf(response)).toBe("supper-club-pick-list-2027-02-07.csv");
    // The header and the total row's label are the test above's; this is the week's counts and its total.
    const rows = parseCsv(await response.text()).slice(1);
    expect(rows.slice(0, -1)).toEqual([
      ["3–4 people", "Standard", "2"],
      ["3–4 people", "Vegan", "0"],
      ["2 people", "Standard", "1"],
      ["2 people", "Vegan", "1"],
    ]);
    expect(rows.at(-1)?.at(-1)).toBe("4");
  });
});

// Issue 291: the route reads its product from the URL through requireAdminProduct: one accepted and one refused case.
describe("issue 291 — the pick list under its product", () => {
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

  it("AC5: for another weekly product's id it is that product's pick list: its one meal, not the Supper Club's three", async () => {
    const lunch = addSupperClub(services.repo, { name: "Lunch Club" });
    await subscribe(services.repo, lunch, TAM, ["2 people", "Vegan"]);
    const rows = parseCsv(await (await getFor(lunch.id, `?week=${FEB_14}`)).text());
    expect(rows.at(-1)?.at(-1)).toBe("1");
  });

  it("AC7: a season's id answers 404, before a box is read", async () => {
    const season = services.repo.addProduct(SEASON);
    const boxes = vi.spyOn(services.repo, "listWeekBoxes");
    await expect(notFoundOf(getFor(season.id, `?week=${FEB_14}`))).resolves.toBe(true);
    expect(boxes).not.toHaveBeenCalled();
  });
});

// Issue 340, AC3: the download records the admin's own export event: the file, and one row per option combination the
// pick list holds, zeros included, the header and the "Meals to make" total not among them.
describe("AC3 (issue 340) — the download is recorded", () => {
  it("AC3: an admin's download records exactly one export event, keyed and acted by the admin, with the filename it sent and the pick list's four combinations as rows", async () => {
    await signInAs(services.repo, request.current, services.secret, "admin");
    const [admin] = await services.repo.listAdmins();
    if (!admin) throw new Error("no admin signed in");
    await fourMembers(services.repo, product);

    // February 14: two sizes by two menus, one of them at zero meals.
    const response = await get(`?week=${FEB_14}`);

    expect(services.repo.events()).toEqual([
      { kind: "export", memberId: admin.id, detail: { file: filenameOf(response), rows: 4 }, actor: { member: admin.id } },
    ]);
  });
});
