import { expect, test as base } from "@playwright/test";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { resetDev } from "../db/reset-dev.js";
import { runSeed } from "../db/seed.js";
import { PostgresRepository } from "../src/adapters/postgres-repository.js";
import { en } from "../src/messages/en.js";
import { SUPPER_CLUB_PRODUCT_NAME } from "../src/products.js";
import { e2eDatabaseUrl } from "./database";

export { expect };

/**
 * `test`, with every test starting from an emptied e2e database with the `members` and `supper-club`
 * seeds. The Supper Club's row is there because `/`, the landing page (issue 98), reads it (`requireSupperClub`) and
 * 500s without it, as `/supper-club` does, so every landing on `/`, after sign-out or a tap on the farm's name, needs it.
 */
export const test = base.extend<{ freshDatabase: void }>({
  freshDatabase: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from a destructured first argument, and this needs none.
    async ({}, use) => {
      const url = e2eDatabaseUrl();
      await resetDev(url);
      await runSeed("members", url);
      await runSeed("supper-club", url);
      await use();
    },
    { auto: true },
  ],
});

type OutboxMessage = { to: string; subject: string; text: string };

async function outbox(request: APIRequestContext, email: string): Promise<OutboxMessage[]> {
  const response = await request.get("/dev/outbox", { params: { to: email } });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { messages: OutboxMessage[] };
  return body.messages;
}

/** How many messages the dev outbox holds for `email`. */
export async function outboxCount(request: APIRequestContext, email: string): Promise<number> {
  return (await outbox(request, email)).length;
}

/**
 * Polls the outbox until a message to `email` past `previousCount` arrives — the code is sent after
 * the response — and returns its 6 digits.
 */
export async function waitForSignInCode(
  request: APIRequestContext,
  email: string,
  previousCount: number,
): Promise<string> {
  let message: OutboxMessage | undefined;
  await expect
    .poll(
      async () => {
        message = (await outbox(request, email))[previousCount];
        return message !== undefined;
      },
      { message: `no sign-in message to ${email} past ${previousCount} in the outbox` },
    )
    .toBe(true);
  const code = /\b\d{6}\b/.exec(message?.text ?? "")?.[0];
  if (!code) throw new Error(`the message to ${email} holds no 6-digit code: ${message?.text}`);
  return code;
}

/**
 * The header's Sign out button: what shows a page is signed in (issue 97). It is drawn twice, in the bar at
 * 1024px and wider and at the drawer's foot below it (issue 159); this is the one a width shows, so strict mode never sees two.
 */
export const headerSignOut = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: en["home.signOut"], exact: true }).filter({ visible: true });

/**
 * The signed-in header's hamburger, below 1024px (issue 159): the drawer's `<summary>`, which has no role to find it by.
 * Its name is visually hidden text, so `hasText` still finds it; "Menu" is typed here.
 */
export const headerMenu = (page: Page) => page.getByRole("banner").locator("summary").filter({ hasText: "Menu" }).filter({ visible: true });

/** Opens the header's Menu when its button is showing and Sign out is not: the width where Sign out sits in it. */
async function openMenuForSignOut(page: Page): Promise<void> {
  // Whichever the width shows: Sign out in the row, or the Menu button holding it; both, once the Menu is open.
  await expect(headerSignOut(page).or(headerMenu(page)).first()).toBeVisible();
  if ((await headerMenu(page).isVisible()) && !(await headerSignOut(page).isVisible())) await headerMenu(page).click();
}

/** Expects the page signed in (issue 155): the Menu opened where Sign out sits in it, then the one Sign out showing. */
export async function expectSignedIn(page: Page): Promise<void> {
  await openMenuForSignOut(page);
  await expect(headerSignOut(page)).toBeVisible();
}

/**
 * Expects the member to have ended on /account, signed in (issue 260, AC10). Your details is waited for first: a page that
 * sends the member on shows /account in the address bar on the way, so the URL alone says nothing about staying.
 */
export async function expectOnAccount(page: Page): Promise<void> {
  await expect(page.getByRole("main").locator('input[name="firstName"]')).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
  await expectSignedIn(page);
}

/**
 * Waits until the page's script is running on `control` (issue 235): React has hydrated it, which writes its props onto the
 * element, and a frame or two has passed for its effects. A page can be used before then, as the server sent it, so a test
 * of what the script does to a page waits for this before it reads or uses the page.
 */
export async function scriptHasRun(control: Locator): Promise<void> {
  await expect
    .poll(() => control.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps$"))), { message: "the page's script never ran" })
    .toBe(true);
  await control.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))));
}

/** Signs out through the header (issue 155): the Menu opened where Sign out sits in it, then Sign out submitted. */
export async function signOut(page: Page): Promise<void> {
  await openMenuForSignOut(page);
  await headerSignOut(page).click();
}

/**
 * Issue 291: the Supper Club's id in the e2e database, which every one of its admin URLs carries
 * (`src/admin-paths.ts` builds them). The `supper-club` seed above makes it, so every test has one.
 */
export async function supperClubId(): Promise<string> {
  const repo = new PostgresRepository(e2eDatabaseUrl());
  try {
    const product = await repo.findProductByName(SUPPER_CLUB_PRODUCT_NAME);
    expect(product, "the supper-club seed makes the Supper Club").not.toBeNull();
    return product?.id ?? "";
  } finally {
    await repo.close();
  }
}

/**
 * Signs `email` in at /sign-in with the code the outbox receives, and waits for where that lands, signed in: `landing`,
 * `/account` for every member, a Supper Club subscription or none (issue 260).
 */
export async function signIn(page: Page, request: APIRequestContext, email: string, landing = "/account"): Promise<void> {
  const before = await outboxCount(request, email);
  await page.goto("/sign-in");
  await page.getByLabel(en["signIn.emailLabel"]).fill(email);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  const code = await waitForSignInCode(request, email, before);
  await page.getByLabel(en["signIn.codeLabel"]).fill(code);
  await page.getByRole("button", { name: en["signIn.submitCode"], exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === landing);
  await expectSignedIn(page);
}

/**
 * As `waitForSignInCode`, for the link email: polls until a message to `email` past `previousCount`
 * arrives and returns the sign-in link in it.
 */
export async function waitForSignInLink(
  request: APIRequestContext,
  email: string,
  previousCount: number,
): Promise<string> {
  let message: OutboxMessage | undefined;
  await expect
    .poll(
      async () => {
        message = (await outbox(request, email))[previousCount];
        return message !== undefined;
      },
      { message: `no sign-in message to ${email} past ${previousCount} in the outbox` },
    )
    .toBe(true);
  const link = /https?:\/\/\S+\/sign-in\/link\?token=[A-Za-z0-9_-]+/.exec(message?.text ?? "")?.[0];
  if (!link) throw new Error(`the message to ${email} holds no sign-in link: ${message?.text}`);
  return link;
}
