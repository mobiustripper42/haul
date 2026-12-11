// Issue 285, AC11, as issue 331 left it: each photo on /csa is drawn whole at its file's own proportions, which only a real
// build and a real browser can show (Vitest hands a test a stand-in size, vitest.config.ts). The copy the browser receives
// is sized to its column (issue 331, e2e/photos.spec.ts), so the proportions are the width and height the build puts on it.
//
// Issue 285, AC13: a size picked on /csa survives the round trip through the full sign-in pages in a real browser,
// cookies through redirects, on desktop and mobile. Each test starts from an emptied e2e database with the `members` and
// `supper-club` seeds (fixtures.ts), and this file adds the `summer-2027` seed. It runs on the real clock, so it holds
// through that seed's last pickup date (2027-10-31) and fails after it, when /csa itself is Not Found (AC2).
//
// The sizes are found by role and order: the second radio is the seed's second size, and no wording names it. The buttons
// and fields are found by the catalog's wording (`en`); the signed-in line is read by its catalog line, which the page
// picks between two (`signedInText`).
import type { Page } from "@playwright/test";
import { runSeed } from "../db/seed.js";
import { createTranslator } from "../src/i18n.js";
import { en } from "../src/messages/en.js";
import { e2eDatabaseUrl } from "./database";
import { expect, signIn, test } from "./fixtures";

const ERIC = "eric@ocf.xx";
// The `members` seed's name for ERIC (db/seeds/members.ts).
const ERIC_NAME = "Eric Stoffer";

const t = createTranslator("en");

const sizes = (page: Page) => page.getByRole("main").getByRole("radio");

test.beforeEach(async () => {
  await runSeed("summer-2027", e2eDatabaseUrl());
});

test("AC13: pick the second size, press the card's Sign in, enter the code, and land on /csa with the second size picked, signed in", async ({ page, request }) => {
  await page.goto("/csa");
  await expect(sizes(page)).toHaveCount(2);
  await sizes(page).nth(1).check();

  await page.getByRole("main").getByRole("button", { name: en["home.signIn"], exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/sign-in");

  await signIn(page, request, ERIC, "/csa");

  await expect(sizes(page).nth(1)).toBeChecked();
  await expect(page.getByRole("main").getByText(t("supperClub.signedInAsNamed", { name: ERIC_NAME, email: ERIC }), { exact: true })).toBeVisible();
});

test("AC11: each photo on /csa is drawn whole at its file's proportions", async ({ page }) => {
  await page.goto("/csa");
  const photos = page.getByRole("main").getByRole("img");
  await expect(photos).toHaveCount(2);
  for (const photo of await photos.all()) {
    // The file has arrived and decoded: a photo the browser cannot show has a natural width of 0.
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // The file's own width and height, which the build reads from the file and Photo puts on the element.
    const file = { width: Number(await photo.getAttribute("width")), height: Number(await photo.getAttribute("height")) };
    // Drawn whole: the box the photo stands in has the file's proportions, within a pixel of rounding either way.
    const box = await photo.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs((box?.width ?? 0) * file.height - (box?.height ?? 0) * file.width)).toBeLessThanOrEqual(file.width + file.height);
  }
});
