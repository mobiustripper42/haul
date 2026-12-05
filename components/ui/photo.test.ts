// Issue 285, AC11: Photo, the one component that draws an image (DEC-024, DEC-068): one `img` with the address, width
// and height of the file it is given and the `alt` it is given. The photo is shown whole, at the file's own
// proportions: no class crops it or fixes its shape. Its width in the column and its radius are looked at by hand (AC14).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf, utilitiesOf } from "../../app/screen-test-helpers";
import { Photo } from "./photo";

const render = (file: { src: string; width: number; height: number }) =>
  attributesOf(renderToStaticMarkup(createElement(Photo, { file, alt: "The farm" })), "img");

describe("AC11 — Photo", () => {
  it.each([
    ["a square file", { src: "/photos/square.avif", width: 914, height: 914 }],
    ["a file that is not square", { src: "/photos/landscape.avif", width: 1600, height: 1200 }],
  ])("AC11: %s renders one img with the file's src, width and height and the alt it is given", (_name, file) => {
    expect(render(file)).toEqual([
      expect.objectContaining({ src: file.src, alt: "The farm", width: String(file.width), height: String(file.height) }),
    ]);
  });

  it("AC11: no class crops the photo or fixes its shape, and its height follows its width", () => {
    const classes = utilitiesOf(render({ src: "/photos/square.avif", width: 914, height: 914 })[0]?.class);
    expect(classes.filter((name) => name.startsWith("aspect-") || name.startsWith("object-"))).toEqual([]);
    expect(classes).toContain("w-full");
    expect(classes).toContain("h-auto");
  });
});
