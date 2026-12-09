// Issue 339, AC1: the link-preview crop is a JPEG at link-preview size. Its bytes are read, never imported:
// vitest.config.ts turns an imported image into a 4×3 stand-in. Any start-of-frame marker counts, since the
// source photo is progressive (SOF2) and the crop may be either.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PREVIEW_IMAGE } from "./paths";

const PREVIEW_FILE = new URL("../public/photos/supper-club-week-1-preview.jpg", import.meta.url);

const JPEG_START = Buffer.from([0xff, 0xd8]);
// SOF0–SOF15, but for C4 (DHT), C8 (reserved) and CC (DAC), which share the range.
const isStartOfFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

/** The width and height in the first frame header, walking the segments that come before it. */
const frameSize = (bytes: Buffer): [number, number] | undefined => {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1; // a fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return undefined; // scan data or the end, with no frame header before it
    if (isStartOfFrame(marker)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return undefined;
};

describe("AC1 — the preview crop", () => {
  it("AC1: public/photos/supper-club-week-1-preview.jpg is a JPEG whose frame header gives 1200×630, PREVIEW_IMAGE's size", () => {
    expect(existsSync(PREVIEW_FILE), "public/photos/supper-club-week-1-preview.jpg exists").toBe(true);
    const bytes = readFileSync(PREVIEW_FILE);
    expect(bytes.subarray(0, 2)).toEqual(JPEG_START);
    const size = frameSize(bytes);
    expect(size).toEqual([1200, 630]);
    expect(size).toEqual([PREVIEW_IMAGE.width, PREVIEW_IMAGE.height]);
  });
});
