// Issue 291, AC9: the band under a product page's bar, and the link it holds, which the drawer puts first: one component,
// ProductBackLink, so the band's link and the drawer's are the same. Where the header puts them is app/site-header.test.ts's;
// here, what each draws. Read as the tree ProductBand returns and as markup through react-dom/server.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf, findAll, textsOf } from "../../app/screen-test-helpers";
import { ProductBackLink, ProductBand } from "./product-band";

const PROPS = { name: "Summer 2027", href: "/admin", label: "Summer 2027, the product list" };

describe("AC9 — ProductBand and ProductBackLink", () => {
  it("AC9: ProductBand holds one ProductBackLink, given the band's name, destination and label", () => {
    expect(findAll(ProductBand(PROPS) as never, ProductBackLink).map((link) => link.props)).toEqual([PROPS]);
  });

  it("AC9: ProductBackLink is one link, to its destination, showing the product's name", () => {
    const html = renderToStaticMarkup(createElement(ProductBackLink, PROPS));
    expect(attributesOf(html, "a").map((link) => link.href)).toEqual(["/admin"]);
    expect(textsOf(html)).toEqual(["Summer 2027"]);
  });
});
