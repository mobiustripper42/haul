// AC13: `await RootLayout({ children })` rendered through react-dom/server with `next/headers` faked.
// Issue 97, AC7: the root layout ends every page with the footer. SiteFooter's own markup is the footer's
// tests'; here it is faked, so what is read is the one thing the layout decides: where it goes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RootLayout, { generateMetadata } from "./layout";
import { emptyRequest } from "./next-headers-fake";
import { textsOf } from "./screen-test-helpers";
import { PREVIEW_IMAGE } from "./paths";
import { getSiteUrl } from "./services";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("./next-headers-fake").RequestState }));
vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("./next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
// Issue 19: `localFont` throws when called outside Next's compiler, so the layout's fonts are mocked.
vi.mock("./fonts", () => ({ fontVariables: "font-variables" }));
vi.mock("./site-footer", () => ({ SiteFooter: async () => createElement("footer", null, "the footer") }));

beforeEach(() => {
  request.current = emptyRequest();
});

const htmlTag = async (): Promise<string> => {
  const markup = renderToStaticMarkup(await RootLayout({ children: null }));
  const tag = markup.match(/<html\b[^>]*>/)?.[0];
  if (!tag) throw new Error(`no <html> element in: ${markup}`);
  return tag;
};

// Issue 187, AC2: the page's lang follows getLanguage, which is always English; its cases are
// app/language.test.ts's, so one goes through here.
describe("AC2 (issue 187) — <html lang> is en for any request", () => {
  it('AC2: renders <html lang="en"> with a lang cookie of es and an Accept-Language of es', async () => {
    request.current.cookies = { lang: "es" };
    request.current.headers = { "accept-language": "es-MX,es;q=0.9" };
    expect(await htmlTag()).toMatch(/\slang="en"/);
  });
});

describe("AC7 (issue 97) — every page ends with the footer", () => {
  it("AC7: <body> holds the page, then the footer, and nothing after it", async () => {
    const markup = renderToStaticMarkup(await RootLayout({ children: createElement("p", null, "child") }));
    const body = /<body\b[^>]*>([\s\S]*)<\/body>/.exec(markup)?.[1];
    if (body === undefined) throw new Error(`no <body> element in: ${markup}`);
    expect(textsOf(body)).toEqual(["child", "the footer"]);
  });
});

// Issue 334, AC3: a shared link previews the farm's name and a one-line description. Which catalog key
// fills which field is the Wording's, checked by hand at AC5; here, that each field is filled.
describe("AC3 (issue 334) — generateMetadata", () => {
  const filled = expect.stringMatching(/\S/);

  beforeEach(() => {
    vi.stubEnv("SITE_URL", "https://members.example.test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("AC3: metadataBase is the site's address", async () => {
    const { metadataBase } = await generateMetadata();
    expect(metadataBase).toBeInstanceOf(URL);
    expect(String(metadataBase)).toBe(new URL(getSiteUrl()).href);
  });

  it("AC3: gives a description, and an Open Graph website with a site name, title and description", async () => {
    expect(await generateMetadata()).toMatchObject({
      description: filled,
      openGraph: { type: "website", siteName: filled, title: filled, description: filled },
    });
  });
});

// Issue 339, AC2: every page's preview names the crop. Which catalog line fills `alt` is the Wording's,
// checked at the hand-back; here, that it is filled. The other Open Graph fields are issue 334's above.
describe("AC2 — generateMetadata names the preview image", () => {
  beforeEach(() => {
    vi.stubEnv("SITE_URL", "https://members.example.test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("AC2: openGraph.images is one entry with PREVIEW_IMAGE's path, width and height and a non-empty alt", async () => {
    const { openGraph } = await generateMetadata();
    expect(openGraph?.images).toEqual([
      { url: PREVIEW_IMAGE.path, width: PREVIEW_IMAGE.width, height: PREVIEW_IMAGE.height, alt: expect.stringMatching(/\S/) },
    ]);
  });
});
