// Issue 55, AC1: the name the Supper Club page finds its product by, and the seed writes it under.
import { describe, expect, it } from "vitest";
import {
  adminSections,
  cheapestChoices,
  isSoldOut,
  priceOfChoices,
  salesState,
  SUPPER_CLUB_PRODUCT_NAME,
  type ProductOptionType,
  type ProductWithOptions,
} from "./products.js";

describe("AC1 — the Supper Club's product name", () => {
  it('AC1: SUPPER_CLUB_PRODUCT_NAME is "Supper Club"', () => {
    expect(SUPPER_CLUB_PRODUCT_NAME).toBe("Supper Club");
  });
});

describe("AC2 (issue 56) — the price of a pick", () => {
  const product: ProductWithOptions = {
    id: "product",
    name: "Supper Club",
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [
      {
        id: "size",
        name: "How many people?",
        position: 1,
        options: [
          { id: "two", name: "2 people", priceCents: 5000, position: 1 },
          { id: "four", name: "3–4 people", priceCents: 8000, position: 2 },
        ],
      },
      {
        id: "menu",
        name: "Which menu?",
        position: 2,
        options: [
          { id: "standard", name: "Standard", priceCents: 0, position: 1 },
          { id: "vegan", name: "Vegan", priceCents: 250, position: 2 },
        ],
      },
    ],
  };

  it("AC2: priceOfChoices is the sum of the picked options", () => {
    expect(priceOfChoices(product, { size: "four", menu: "vegan" })).toBe(8250);
  });

  it("AC2: another pick gives another sum", () => {
    expect(priceOfChoices(product, { size: "two", menu: "standard" })).toBe(5000);
  });
});

describe("AC3 (issue 57) — isSoldOut, the one comparison of held spots with the cap", () => {
  it("AC3: held spots at the cap are sold out", () => {
    expect(isSoldOut({ cap: 50 }, 50)).toBe(true);
  });

  it("AC3: held spots past the cap are sold out, as a lowered cap leaves them", () => {
    expect(isSoldOut({ cap: 30 }, 50)).toBe(true);
  });

  it("AC3: one spot short of the cap is not, which guards the two above", () => {
    expect(isSoldOut({ cap: 50 }, 49)).toBe(false);
  });
});

// Issue 141: the menu page's join panel, "{price} for {size}": the cheapest option of each type, and the name of the
// cheapest option of the first type that is not the menu type. The page takes one case through it.
describe("AC7 (issue 141) — cheapestChoices", () => {
  // The cheaper option of each type sits second, so position order alone never finds it.
  const SIZE: ProductOptionType = {
    id: "size",
    name: "How many people?",
    position: 1,
    menuTexts: false,
    options: [
      { id: "four", name: "Portioned for 4", priceCents: 7400, position: 1 },
      { id: "two", name: "Portioned for 2", priceCents: 4200, position: 2 },
    ],
  };
  const MENU: ProductOptionType = {
    id: "menu",
    name: "Which menu?",
    position: 2,
    menuTexts: true,
    options: [
      { id: "vegan", name: "Vegan", priceCents: 250, position: 1 },
      { id: "standard", name: "Standard", priceCents: 0, position: 2 },
    ],
  };
  const of = (optionTypes: ProductOptionType[]): ProductWithOptions => ({
    id: "product",
    name: "Supper Club",
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes,
  });

  it("AC7: the choices are the cheapest option of each type, and the size is the size type's cheapest option's name", () => {
    expect(cheapestChoices(of([SIZE, MENU]))).toEqual({ choices: { size: "two", menu: "standard" }, sizeName: "Portioned for 2" });
  });

  it("AC7: the choices' price is the panel's price, through priceOfChoices", () => {
    const product = of([SIZE, MENU]);
    expect(priceOfChoices(product, cheapestChoices(product).choices)).toBe(4200);
  });

  it("AC7: with the menu type first, the size is still the first type that is not the menu type", () => {
    const menuFirst = of([
      { ...MENU, position: 1 },
      { ...SIZE, position: 2 },
    ]);
    expect(cheapestChoices(menuFirst).sizeName).toBe("Portioned for 2");
  });

  it("AC7: with no type marked menuTexts, the size is the first type's cheapest option", () => {
    expect(cheapestChoices(of([SIZE, { ...MENU, menuTexts: false }])).sizeName).toBe("Portioned for 2");
  });

  it("AC7: a product whose only type is the menu type has no size: null", () => {
    expect(cheapestChoices(of([MENU]))).toEqual({ choices: { menu: "standard" }, sizeName: null });
  });
});

// Issue 282: whether a product is on sale at an instant. The window is half-open: it opens at salesOpen and closes at
// salesClose; a bound that is null or absent never limits.
describe("AC6 (issue 282) — salesState", () => {
  const OPEN = new Date("2027-03-01T05:00:00.000Z");
  const CLOSE = new Date("2027-06-01T04:00:00.000Z");
  const before = (at: Date) => new Date(at.getTime() - 1);
  const after = (at: Date) => new Date(at.getTime() + 1);
  const BOTH = { salesOpen: OPEN, salesClose: CLOSE };

  it("AC6: before salesOpen is not_open", () => {
    expect(salesState(BOTH, before(OPEN))).toBe("not_open");
    expect(salesState({ salesOpen: OPEN, salesClose: null }, before(OPEN))).toBe("not_open");
  });

  it("AC6: at salesOpen is open, and a moment after it", () => {
    expect(salesState(BOTH, OPEN)).toBe("open");
    expect(salesState(BOTH, after(OPEN))).toBe("open");
  });

  it("AC6: a moment before salesClose is open", () => {
    expect(salesState(BOTH, before(CLOSE))).toBe("open");
  });

  it("AC6: at salesClose is closed, and after it", () => {
    expect(salesState(BOTH, CLOSE)).toBe("closed");
    expect(salesState(BOTH, after(CLOSE))).toBe("closed");
    expect(salesState({ salesOpen: null, salesClose: CLOSE }, CLOSE)).toBe("closed");
  });

  it("AC6: a null salesOpen never limits: before what would be the opening is open while salesClose is ahead", () => {
    expect(salesState({ salesOpen: null, salesClose: CLOSE }, before(OPEN))).toBe("open");
  });

  it("AC6: a null salesClose never limits: long after what would be the close is open once salesOpen is past", () => {
    expect(salesState({ salesOpen: OPEN, salesClose: null }, after(CLOSE))).toBe("open");
  });

  it("AC6: both bounds null, or both absent, is open at any instant", () => {
    expect(salesState({ salesOpen: null, salesClose: null }, before(OPEN))).toBe("open");
    expect(salesState({}, after(CLOSE))).toBe("open");
  });

  it("AC6: an absent bound never limits, as a null one: salesOpen absent with salesClose passed is closed, salesClose absent before salesOpen is not_open", () => {
    expect(salesState({ salesClose: CLOSE }, after(CLOSE))).toBe("closed");
    expect(salesState({ salesOpen: OPEN }, before(OPEN))).toBe("not_open");
  });
});

// Issue 291: a product's sections, a pure rule the pages and the header read. Here its edge cases; the header
// (app/site-header.test.ts) and requireAdminProduct (app/admin/admin-product.test.ts) each carry one accepted and one
// refused case through it. The admin's product list, productList, is src/season.test.ts's (issue 292 moved it there).
describe("issue 291 — adminSections", () => {
  const MENU_TYPE: ProductOptionType = {
    id: "menu",
    name: "Which menu",
    position: 2,
    menuTexts: true,
    options: [{ id: "std", name: "Standard", priceCents: 0, position: 1 }],
  };
  const SIZE_TYPE: ProductOptionType = { id: "size", name: "Size", position: 1, options: [{ id: "full", name: "Full", priceCents: 5000, position: 1 }] };

  const product = (over: Partial<ProductWithOptions> & { id: string }): ProductWithOptions => ({
    name: over.id,
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [SIZE_TYPE],
    ...over,
  });

  describe("AC8 — adminSections: the sections a product has, in the header's order", () => {
    it("AC8: a weekly product with a menuTexts type has Members, Menus, Weeks and Weekly lists", () => {
      expect(adminSections(product({ id: "supper", optionTypes: [SIZE_TYPE, MENU_TYPE] }))).toEqual(["members", "menus", "weeks", "lists"]);
    });

    it("AC8: a weekly product with no menuTexts type has Members, Weeks and Weekly lists", () => {
      expect(adminSections(product({ id: "lunch" }))).toEqual(["members", "weeks", "lists"]);
    });

    it("AC8: a product whose billing is absent reads as weekly, Menus included when it has a menuTexts type", () => {
      expect(adminSections(product({ id: "supper", optionTypes: [MENU_TYPE, SIZE_TYPE] }))).toEqual(["members", "menus", "weeks", "lists"]);
    });

    it("AC8: a prepaid product with no menuTexts type has Members only", () => {
      expect(adminSections(product({ id: "summer", billing: "prepaid", lastPickupDate: "2027-10-31" }))).toEqual(["members"]);
    });

    it("AC8: a prepaid product with a menuTexts type has Members and Menus", () => {
      expect(adminSections(product({ id: "summer", billing: "prepaid", lastPickupDate: "2027-10-31", optionTypes: [SIZE_TYPE, MENU_TYPE] }))).toEqual([
        "members",
        "menus",
      ]);
    });

    it("AC8: a type whose menuTexts is false gives no Menus", () => {
      expect(adminSections(product({ id: "lunch", billing: "weekly", optionTypes: [SIZE_TYPE, { ...MENU_TYPE, menuTexts: false }] }))).toEqual([
        "members",
        "weeks",
        "lists",
      ]);
    });
  });
});
