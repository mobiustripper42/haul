// Issue 331: each photo reaches the browser at a byte size that fits the width it is drawn at. What only a real server and a
// real browser can show lives here: which copy of a photo the browser fetches and receives (AC2, AC3), what format the image
// service answers with (AC4), and the shape the landing page's cards draw their photos at (AC5). That `Photo` offers the
// browser a choice of sizes is components/ui/photo.test.ts's (AC1); that /csa and /supper-club keep their photos whole is
// e2e/csa.spec.ts's and e2e/supper-club.spec.ts's.
//
// The e2e server is `next dev`, where `/_next/image` is Next's own optimizer, not Vercel's service: these prove `Photo` and
// the `images.formats` key do their job, not what Vercel sends in production.
//
// Each test starts from an emptied e2e database with the `members` and `supper-club` seeds (fixtures.ts), and this file adds
// the `summer-2027` seed, so `/` draws both cards and `/csa` is there. It runs on the real clock, so it holds through that
// seed's last pickup date (2027-10-31) and fails after it. Photos are found by role; no wording names them.
import { readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator, Page, Response, TestInfo } from "@playwright/test";
import { runSeed } from "../db/seed.js";
import { e2eDatabaseUrl } from "./database";
import { expect, test } from "./fixtures";

const PHOTOS_DIR = fileURLToPath(new URL("../public/photos/", import.meta.url));
const PHOTO_FILES = readdirSync(PHOTOS_DIR);

/** Every page that draws a photo, and how many it draws with a season current. */
const PAGES = [
  { path: "/", photos: 2 },
  { path: "/csa", photos: 2 },
  { path: "/supper-club", photos: 1 },
];

const IMAGE_SERVICE = "/_next/image";

const desktopOnly = (testInfo: TestInfo, why = "lg and wider") => test.skip(testInfo.project.name !== "desktop", why);

test.beforeEach(async () => {
  await runSeed("summer-2027", e2eDatabaseUrl());
});

/**
 * The file in public/photos/ that a path is the file's own address for: `/photos/<file>`, or the build's copy of it,
 * `/_next/static/media/<name>.<hash>.<ext>`. Undefined for any other path, the image service's included.
 */
function photoFileAt(pathname: string): string | undefined {
  const name = pathname.split("/").pop() ?? "";
  return PHOTO_FILES.find((file) => {
    const dot = file.lastIndexOf(".");
    return name === file || (name.startsWith(`${file.slice(0, dot)}.`) && name.endsWith(file.slice(dot)));
  });
}

/** The file in public/photos/ an image's address draws, whether the address is the file's own or the image service's for it. */
function sourceFileOf(address: string): string | undefined {
  const url = new URL(address);
  if (url.pathname !== IMAGE_SERVICE) return photoFileAt(url.pathname);
  return photoFileAt(new URL(url.searchParams.get("url") ?? "", url.origin).pathname);
}

/** The page's photos, once each has arrived and decoded: a photo the browser cannot show has a natural width of 0. */
async function arrivedPhotos(page: Page, count: number): Promise<Locator[]> {
  const photos = page.getByRole("main").getByRole("img");
  await expect(photos).toHaveCount(count);
  const all = await photos.all();
  for (const photo of all) {
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0);
  }
  return all;
}

for (const { path, photos } of PAGES) {
  test(`AC2: on ${path} at desktop width, every photo arrives narrower than its file in public/photos/, in fewer bytes`, async ({ page }, testInfo) => {
    desktopOnly(testInfo);
    const responses = new Map<string, Response>();
    page.on("response", (response) => {
      responses.set(response.url(), response);
    });
    await page.goto(path);

    for (const photo of await arrivedPhotos(page, photos)) {
      const received = await photo.evaluate((img: HTMLImageElement) => ({ address: img.currentSrc, width: img.naturalWidth }));
      const file = sourceFileOf(received.address);
      expect(file, `the file ${received.address} draws`).toBeDefined();
      // The file's own width, decoded by the same browser from its own address in public/.
      const fileWidth = await page.evaluate(async (address) => {
        const img = new Image();
        img.src = address;
        await img.decode();
        return img.naturalWidth;
      }, `/photos/${file}`);
      const response = responses.get(received.address);
      expect(response, `the response for ${received.address}`).toBeDefined();
      const receivedBytes = (await response!.body()).length;

      expect(received.width).toBeLessThan(fileWidth);
      expect(receivedBytes).toBeLessThan(statSync(`${PHOTOS_DIR}${file}`).size);
    }
  });

  test(`AC3: on ${path}, every photo request goes to the image service, none to a photo file's own address`, async ({ page }) => {
    const requested: URL[] = [];
    page.on("request", (request) => {
      requested.push(new URL(request.url()));
    });
    await page.goto(path);

    const drawnFrom: string[] = [];
    for (const photo of await arrivedPhotos(page, photos)) {
      drawnFrom.push(new URL(await photo.evaluate((img: HTMLImageElement) => img.currentSrc)).pathname);
    }
    expect(requested.filter((url) => photoFileAt(url.pathname) !== undefined).map((url) => url.pathname)).toEqual([]);
    // And the photos did arrive, each through the image service.
    expect(drawnFrom).toEqual(drawnFrom.map(() => IMAGE_SERVICE));
  });
}

// A JPEG source, so neither answer can be the source file passed through: the CSA's sources are AVIF themselves.
const SERVICE_ADDRESS = `${IMAGE_SERVICE}?url=${encodeURIComponent("/photos/supper-club-week-1.jpg")}&w=640&q=75`;

test("AC4: a request to the image service whose Accept lists image/avif and image/webp is answered in image/avif", async ({ request }, testInfo) => {
  desktopOnly(testInfo, "one server; the screen plays no part");
  const response = await request.get(SERVICE_ADDRESS, { headers: { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" } });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/avif");
});

test("AC4: a request to the image service whose Accept lists image/webp and not image/avif is answered in image/webp", async ({ request }, testInfo) => {
  desktopOnly(testInfo, "one server; the screen plays no part");
  const response = await request.get(SERVICE_ADDRESS, { headers: { Accept: "image/webp,image/*,*/*;q=0.8" } });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/webp");
});

test("AC5: on / at desktop width, both cards draw their photos at the same height, at 4:3", async ({ page }, testInfo) => {
  desktopOnly(testInfo);
  await page.goto("/");

  const boxes: { width: number; height: number }[] = [];
  for (const photo of await arrivedPhotos(page, 2)) {
    const box = await photo.boundingBox();
    expect(box).not.toBeNull();
    boxes.push(box!);
  }
  const [first, second] = boxes;
  expect(Math.abs(first!.height - second!.height)).toBeLessThanOrEqual(1);
  for (const box of boxes) {
    // 4:3, within a pixel of rounding either way.
    expect(Math.abs(box.width * 3 - box.height * 4)).toBeLessThanOrEqual(7);
  }
});
