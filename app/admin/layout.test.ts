// Issue 373, AC5: every admin page sits inside the compact mode, so admin keeps today's type sizes on every screen.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AdminLayout from "./layout";

describe("Issue 373 — the admin layout", () => {
  it("AC5: wraps the page in one element carrying density-compact, laid out as if it were not there", () => {
    const html = renderToStaticMarkup(createElement(AdminLayout, null, createElement("main", null, "page")));
    expect(html).toMatch(/^<div class="(?=[^"]*\bdensity-compact\b)(?=[^"]*\bcontents\b)[^"]*"><main>page<\/main><\/div>$/);
  });
});
