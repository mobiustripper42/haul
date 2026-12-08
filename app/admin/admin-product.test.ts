// Issue 291, AC7: requireAdminProduct, the one home of a product page's 404: the product is found among `listProducts()` by
// the id its URL names, and must have the section asked for (`adminSections`). The unknown, malformed, missing-section and
// prepaid cases are tested here, once; each page and action carries one accepted and one refused case through it. The
// composition root is mocked and `notFound` throws as the real one does, as the admin pages' tests have it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { SEASON } from "../account/share-fixture";
import { requireAdminProduct } from "./admin-product";
import { addSupperClub, MENUS, SIZES } from "./subscribers-fixture";

const services = vi.hoisted(() => ({ repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository }));

vi.mock("next/navigation", async () => ({
  redirect: (await import("../screen-test-helpers")).throwingRedirect,
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("../services", () => ({ getRepository: () => services.repo }));

/** True when the call was Next's not-found. */
const notFoundOf = async (pending: Promise<unknown>): Promise<boolean> => {
  try {
    await pending;
  } catch (e) {
    if ((e as { notFound?: unknown } | null)?.notFound === true) return true;
    throw e;
  }
  return false;
};

let supperClub: ProductWithOptions;

beforeEach(() => {
  services.repo = new InMemoryRepository();
  supperClub = addSupperClub(services.repo, { optionTypes: [SIZES, { ...MENUS, menuTexts: true }] });
});

describe("AC7 — the product a page reads from its URL", () => {
  it.each(["members", "menus", "weeks", "lists"] as const)("AC7: the Supper Club's id with section %s is the Supper Club", async (section) => {
    await expect(requireAdminProduct(supperClub.id, section)).resolves.toEqual(supperClub);
  });

  it("AC7: of two products, the one whose id is given is the one returned", async () => {
    const lunch = services.repo.addProduct({ ...SEASON, name: "Lunch Club", billing: "weekly", lastPickupDate: null });
    await expect(requireAdminProduct(lunch.id, "weeks")).resolves.toEqual(lunch);
  });

  it("AC7: an id in the shape of a product's that no product has is not found", async () => {
    await expect(notFoundOf(requireAdminProduct("00000000-0000-4000-8000-000000000000", "members"))).resolves.toBe(true);
  });

  it("AC7: an id that is not a UUID is not found", async () => {
    await expect(notFoundOf(requireAdminProduct("not-a-uuid", "members"))).resolves.toBe(true);
  });

  it("AC7: Menus for a product with no menuTexts type is not found", async () => {
    const lunch = services.repo.addProduct({ ...SEASON, name: "Lunch Club", billing: "weekly", lastPickupDate: null });
    await expect(notFoundOf(requireAdminProduct(lunch.id, "menus"))).resolves.toBe(true);
  });

  it.each(["weeks", "lists"] as const)("AC7: %s for a prepaid product is not found", async (section) => {
    const season = services.repo.addProduct(SEASON);
    await expect(notFoundOf(requireAdminProduct(season.id, section))).resolves.toBe(true);
  });

  // Until issue 292 (3.11) lands, a prepaid product's Members, its spreadsheet and its member page answer 404.
  it("AC7: Members for a prepaid product is not found", async () => {
    const season = services.repo.addProduct(SEASON);
    await expect(notFoundOf(requireAdminProduct(season.id, "members"))).resolves.toBe(true);
  });

  it("AC7: Menus for a prepaid product with a menuTexts type is that product: only Members is held back for a season", async () => {
    const season = services.repo.addProduct({ ...SEASON, optionTypes: [...SEASON.optionTypes, { ...MENUS, position: 2, menuTexts: true }] });
    await expect(requireAdminProduct(season.id, "menus")).resolves.toEqual(season);
  });
});
