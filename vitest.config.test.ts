// Issue 285, AC11: under Vitest an imported photo file arrives in the shape Next's build gives it, an address with a width
// and a height, so a component under test is handed what the app hands it (the `imported-image` plugin in
// vitest.config.ts). The size is a stand-in; the file's real size is read in a browser, by e2e/csa.spec.ts.
import { describe, expect, it } from "vitest";
import harvestPhoto from "./public/photos/csa-harvest.avif";
import sharesPhoto from "./public/photos/csa-shares.avif";

describe("AC11 — an imported photo under Vitest", () => {
  it("AC11: each imported photo is an address, a width and a height, and two files have two addresses", () => {
    for (const file of [harvestPhoto, sharesPhoto]) {
      expect(file).toEqual({ src: expect.any(String), width: expect.any(Number), height: expect.any(Number) });
    }
    expect(harvestPhoto.src).not.toBe(sharesPhoto.src);
  });

  it("AC11: importing a photo file that does not exist fails, as it does in the build", async () => {
    const missing = "./public/photos/not-a-photo.avif";
    await expect(import(/* @vite-ignore */ missing)).rejects.toThrow();
  });
});
