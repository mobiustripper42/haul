// Issue 334, AC1: the farm's icon files sit in app/, where Next serves them by file name: an SVG for
// tabs, an ICO for browsers that ask for /favicon.ico, and a 180×180 PNG for a phone's home screen.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const file = (name: string): Buffer | undefined => {
  const path = new URL(`./${name}`, import.meta.url);
  return existsSync(path) ? readFileSync(path) : undefined;
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ICO_HEADER = Buffer.from([0x00, 0x00, 0x01, 0x00]);

describe("AC1 (issue 334) — the icon files", () => {
  it("AC1: app/icon.svg is an SVG", () => {
    const bytes = file("icon.svg");
    expect(bytes, "app/icon.svg exists").toBeDefined();
    expect(bytes?.toString("utf8")).toMatch(/^\s*(<\?xml[^>]*>\s*)?<svg\b/);
  });

  it("AC1: app/favicon.ico is an ICO", () => {
    const bytes = file("favicon.ico");
    expect(bytes, "app/favicon.ico exists").toBeDefined();
    expect(bytes?.subarray(0, 4)).toEqual(ICO_HEADER);
    expect(bytes?.readUInt16LE(4), "image count").toBeGreaterThan(0);
  });

  it("AC1: app/apple-icon.png is a 180×180 PNG", () => {
    const bytes = file("apple-icon.png");
    expect(bytes, "app/apple-icon.png exists").toBeDefined();
    expect(bytes?.subarray(0, 8)).toEqual(PNG_SIGNATURE);
    // The IHDR chunk comes first: its width and height are the big-endian words at 16 and 20.
    expect(bytes?.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect([bytes?.readUInt32BE(16), bytes?.readUInt32BE(20)]).toEqual([180, 180]);
  });
});
