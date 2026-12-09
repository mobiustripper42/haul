// Issue 291: the admin's paths name their product, `/admin/products/<id>/…` (AC1, AC5), and have one home in the core, which
// the menu run's email builds its Weeks link from (AC13). Each builder's whole output is asserted here; the pages and actions
// that use them are read against these builders.
import { describe, expect, it } from "vitest";
import {
  adminListsPath,
  adminMemberPath,
  adminMembersCsvPath,
  adminMenuNewPath,
  adminMenuPath,
  adminPickListCsvPath,
  adminPickupPrintPath,
  adminProductPath,
  adminSkipsCsvPath,
  duplicateMenuPath,
} from "./admin-paths.js";

const PRODUCT = "4f1c2d3e-0000-4000-8000-000000000001";
const SUBSCRIPTION = "9a8b7c6d-0000-4000-8000-000000000002";
const MENU = "1b2c3d4e-0000-4000-8000-000000000003";
const WEEK = "2027-02-14";

describe("AC1 — a product's row opens its Members", () => {
  it("AC1: adminProductPath(id, members) is /admin/products/<id>/members", () => {
    expect(adminProductPath(PRODUCT, "members")).toBe(`/admin/products/${PRODUCT}/members`);
  });
});

describe("AC5 — the Supper Club's screens are under its product", () => {
  it.each([
    ["menus", `/admin/products/${PRODUCT}/menus`],
    ["weeks", `/admin/products/${PRODUCT}/weeks`],
    ["lists", `/admin/products/${PRODUCT}/lists`],
  ] as const)("AC5: adminProductPath(id, %s) is %s", (section, path) => {
    expect(adminProductPath(PRODUCT, section)).toBe(path);
  });

  it("AC5: adminMembersCsvPath is /admin/products/<id>/members.csv", () => {
    expect(adminMembersCsvPath(PRODUCT)).toBe(`/admin/products/${PRODUCT}/members.csv`);
  });

  it("AC5: adminMemberPath is /admin/products/<id>/members/<subscription>", () => {
    expect(adminMemberPath(PRODUCT, SUBSCRIPTION)).toBe(`/admin/products/${PRODUCT}/members/${SUBSCRIPTION}`);
  });

  it("AC5: adminMenuNewPath is /admin/products/<id>/menus/new", () => {
    expect(adminMenuNewPath(PRODUCT)).toBe(`/admin/products/${PRODUCT}/menus/new`);
  });

  it("AC5: adminMenuPath is /admin/products/<id>/menus/<menu>", () => {
    expect(adminMenuPath(PRODUCT, MENU)).toBe(`/admin/products/${PRODUCT}/menus/${MENU}`);
  });

  it("AC5: duplicateMenuPath is New menu under the product, from the menu given", () => {
    expect(duplicateMenuPath(PRODUCT, MENU)).toBe(`/admin/products/${PRODUCT}/menus/new?from=${MENU}`);
  });

  it.each([
    ["adminListsPath", adminListsPath, `/admin/products/${PRODUCT}/lists?week=${WEEK}`],
    ["adminPickListCsvPath", adminPickListCsvPath, `/admin/products/${PRODUCT}/lists/pick-list.csv?week=${WEEK}`],
    ["adminSkipsCsvPath", adminSkipsCsvPath, `/admin/products/${PRODUCT}/lists/skips.csv?week=${WEEK}`],
    ["adminPickupPrintPath", adminPickupPrintPath, `/admin/products/${PRODUCT}/lists/print?week=${WEEK}`],
  ] as const)("AC5: %s is the weekly lists' path under the product, for the week", (_name, build, path) => {
    expect(build(PRODUCT, WEEK)).toBe(path);
  });
});
