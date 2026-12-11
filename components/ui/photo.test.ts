// Issue 285, AC11, and issue 331: Photo, the one component that draws an image (DEC-024): one `img`, drawn by Next's image
// component, with the width and height of the file it is given and the `alt` it is given, its address and its choice of
// sizes through Next's image service (issue 331, AC1). Without `crop` the photo is shown whole, at the file's own
// proportions: no class crops it or fixes its shape; with `crop="4:3"` it is cut to that one shape (issue 331, AC5). Its
// width in the column and its radius are looked at by hand (issue 285, AC14).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf, utilitiesOf } from "../../app/screen-test-helpers";
import { Photo } from "./photo";

type File = { src: string; width: number; height: number };

const render = (file: File, crop?: "4:3") =>
  attributesOf(renderToStaticMarkup(createElement(Photo, { file, alt: "The farm", ...(crop ? { crop } : {}) })), "img");

/** An address read the way the browser reads it, so its path and its query can be asked for one by one. */
const parsed = (address: string) => new URL(address, "http://localhost");

/** What the image service is asked for at an address: its path, the file it names and the width it names. */
const throughService = (address: string) => {
  const url = parsed(address);
  return { path: url.pathname, file: url.searchParams.get("url"), width: url.searchParams.get("w") };
};

const SQUARE: File = { src: "/photos/square.avif", width: 914, height: 914 };
const LANDSCAPE: File = { src: "/photos/landscape.jpg", width: 1600, height: 1200 };

describe("AC1 — Photo offers the browser a choice of sizes", () => {
  it.each([
    ["a square file", SQUARE],
    ["a file that is not square", LANDSCAPE],
  ])("AC1: %s renders one img with its src through Next's image service, the file's width and height and the alt it is given", (_name, file) => {
    const images = render(file);
    expect(images).toEqual([expect.objectContaining({ alt: "The farm", width: String(file.width), height: String(file.height) })]);
    expect(throughService(images[0]?.src ?? "")).toEqual({ path: "/_next/image", file: file.src, width: expect.stringMatching(/^\d+$/) });
  });

  it("AC1: its srcset lists more than one width, each through Next's image service for the file at that width, and it carries a sizes attribute", () => {
    const [image] = render(LANDSCAPE);
    const candidates = (image?.srcset ?? "")
      .split(/,\s+/)
      .filter(Boolean)
      .map((candidate) => {
        const [address = "", descriptor = ""] = candidate.trim().split(/\s+/);
        return { ...throughService(address), descriptor };
      });
    const widths = new Set(candidates.map((candidate) => candidate.width));
    expect(widths.size).toBeGreaterThan(1);
    for (const candidate of candidates) {
      expect(candidate).toEqual({ path: "/_next/image", file: LANDSCAPE.src, width: expect.stringMatching(/^\d+$/), descriptor: `${candidate.width}w` });
    }
    expect(image?.sizes ?? "").not.toBe("");
  });
});

describe("AC5 — Photo crops to 4:3 only when asked", () => {
  it("AC5: without crop, no class crops the photo or fixes its shape, and its height follows its width", () => {
    const classes = utilitiesOf(render(SQUARE)[0]?.class);
    expect(classes.filter((name) => name.startsWith("aspect-") || name.startsWith("object-"))).toEqual([]);
    expect(classes).toContain("w-full");
    expect(classes).toContain("h-auto");
  });

  it('AC5: with crop="4:3", it carries aspect-4/3 and object-cover', () => {
    const classes = utilitiesOf(render(SQUARE, "4:3")[0]?.class);
    expect(classes).toContain("aspect-4/3");
    expect(classes).toContain("object-cover");
  });
});
