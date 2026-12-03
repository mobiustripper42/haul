// Issue 285, AC11: Photo, the one component that draws an image (DEC-024, DEC-068): one `img` with the `src` and `alt`
// it is given. Its shape, width, crop and radius are looked at by hand (AC14).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { attributesOf } from "../../app/screen-test-helpers";
import { Photo } from "./photo";

const render = (shape: "wide" | "classic") =>
  renderToStaticMarkup(createElement(Photo, { src: "/photos/csa-farm.avif", alt: "The farm", shape }));

describe("AC11 — Photo", () => {
  it.each(["wide", "classic"] as const)("AC11: shape %s renders one img with the src and alt it is given", (shape) => {
    expect(attributesOf(render(shape), "img")).toEqual([expect.objectContaining({ src: "/photos/csa-farm.avif", alt: "The farm" })]);
  });
});
