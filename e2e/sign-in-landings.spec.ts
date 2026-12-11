// Issue 267: where a sign-in lands, in a real browser on desktop and mobile, since it runs on what only a real request has:
// `proxy.ts` copying the page's address into a request header, the Sign in links and the guards carrying it as `returnTo`,
// and the cookie the request-code action holds it in, through the redirects to the code step and back. What each piece does
// alone is Vitest's (app/current-path.test.ts, app/sign-in/hold-return-to.test.ts, app/site-header.test.ts,
// app/session.test.ts); here, the round trips. Each test starts from an emptied e2e database with the `members` and
// `supper-club` seeds (fixtures.ts): ERIC has never joined, LENNY is an admin. Controls are found by role and the English
// wording in `en`; a landing is read from the URL, then the header's Sign out, which shows it signed in.
import type { APIRequestContext, Page, TestInfo } from "@playwright/test";
import { runSeed } from "../db/seed.js";
import { adminListsPath } from "../src/admin-paths.js";
import { en } from "../src/messages/en.js";
import { e2eDatabaseUrl } from "./database";
import { expect, expectSignedIn, headerMenu, outboxCount, signIn, supperClubId, test, waitForSignInCode } from "./fixtures";

const ERIC = "eric@ocf.xx";
const LENNY = "lenny@ocf.xx";
const NEWCOMER = "new@ocf.xx";
/** One of the `subscribers` seed's twelve, each with an active Supper Club subscription (db/seeds/subscribers.ts). */
const SUBSCRIBER = "chidi.abara@example.com";
const SIGN_IN_PANE = "/supper-club/sign-in";

// `next dev` compiles a route on its first visit, and these visit several.
test.describe.configure({ timeout: 90_000 });

/** Exactly this path and query. */
const at = (path: string, search = "") => (url: URL) => url.pathname === path && url.search === search;

/** The header's Sign in a width shows: the banner holds two, in the bar and at the drawer's foot. */
const headerSignIn = (page: Page) => page.getByRole("banner").getByRole("link", { name: en["home.signIn"], exact: true }).filter({ visible: true });

/** Opens the header's Sign in, from the drawer below lg, and waits for the sign-in pane. */
async function openHeaderSignIn(page: Page, testInfo: TestInfo): Promise<void> {
  if (testInfo.project.name === "mobile") await headerMenu(page).click();
  await headerSignIn(page).click();
  await expect(page).toHaveURL((url) => url.pathname === SIGN_IN_PANE);
}

/** On the email step showing, asks for `email`'s code and enters the one the outbox receives. */
async function signInHere(page: Page, request: APIRequestContext, email: string): Promise<void> {
  const before = await outboxCount(request, email);
  await page.getByRole("main").getByLabel(en["signIn.emailLabel"]).fill(email);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  const code = await waitForSignInCode(request, email, before);
  await page.getByLabel(en["signIn.codeLabel"]).fill(code);
  await page.getByRole("button", { name: en["signIn.submitCode"], exact: true }).click();
}

test.describe("AC1 (issue 267) — the header's Sign in brings you back to the page you were on", () => {
  test("AC1: a member who never joined, signing in from the header on /menu with a query, lands on /menu with that query", async ({ page, request }, testInfo) => {
    await page.goto("/menu?from=landings");
    await openHeaderSignIn(page, testInfo);
    await signInHere(page, request, ERIC);

    await expect(page).toHaveURL(at("/menu", "?from=landings"));
    await expectSignedIn(page);
  });

  test("AC1: an active member, signing in from the header on /, lands on /", async ({ page, request }, testInfo) => {
    await runSeed("subscribers", e2eDatabaseUrl());
    await page.goto("/");
    await openHeaderSignIn(page, testInfo);
    await signInHere(page, request, SUBSCRIBER);

    await expect(page).toHaveURL(at("/"));
    await expectSignedIn(page);
  });

  test("AC1: an admin, signing in from the header on a Not Found page, lands on that page's path and query", async ({ page, request }, testInfo) => {
    const response = await page.goto("/menuK?from=landings");
    expect(response?.status()).toBe(404);
    await openHeaderSignIn(page, testInfo);
    await signInHere(page, request, LENNY);

    await expect(page).toHaveURL(at("/menuK", "?from=landings"));
    await expectSignedIn(page);
  });

  test("AC1: a page held from a card's sign-in that was left is replaced by the page the header's Sign in came from", async ({ page, request }, testInfo) => {
    await page.goto("/supper-club");
    await page.getByRole("main").getByRole("button", { name: en["home.signIn"], exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === SIGN_IN_PANE);

    await page.goto("/menu");
    await openHeaderSignIn(page, testInfo);
    await signInHere(page, request, ERIC);

    await expect(page).toHaveURL(at("/menu"));
    await expectSignedIn(page);
  });
});

test.describe("AC3 (issue 267) — a page that needs sign-in brings you back to it", () => {
  test("AC3: a member who opens /account/weeks signed out is sent to /sign-in holding it, and lands on it after signing in", async ({ page, request }) => {
    await page.goto("/account/weeks");
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.searchParams.get("returnTo") === "/account/weeks");

    await signInHere(page, request, ERIC);

    await expect(page).toHaveURL(at("/account/weeks"));
    await expectSignedIn(page);
  });

  test("AC3: an admin who opens a product page with a two-parameter query signed out is sent to /sign-in holding it, and lands on it exactly", async ({ page, request }) => {
    const lists = new URL(`${adminListsPath(await supperClubId(), "2027-01-03")}&view=all`, "http://localhost");
    await page.goto(lists.pathname + lists.search);
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.searchParams.get("returnTo") === lists.pathname + lists.search);

    await signInHere(page, request, LENNY);

    await expect(page).toHaveURL(at(lists.pathname, lists.search));
    await expectSignedIn(page);
  });
});

// At review the operator rewrote AC4: a new account lands back on a product's sales page it started from, and on `/` from
// anywhere else. Which held pages count as a sales page is app/sign-in/hold-return-to.test.ts's; here, the round trip from /menu.
test.describe("AC4 (issue 267) — a new account lands back on the product it started from, or on the landing", () => {
  test("AC4: someone who opens the header's Sign in on /menu, follows it to Create Account and confirms the new account's code, lands on /", async ({ page, request }, testInfo) => {
    await page.goto("/menu");
    await openHeaderSignIn(page, testInfo);
    await page.getByRole("main").getByRole("link", { name: en["supperClub.createAccount"], exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/supper-club/create-account");

    await page.getByLabel(en["createAccount.firstName"]).fill("New");
    await page.getByLabel(en["createAccount.lastName"]).fill("Comer");
    await page.getByLabel(en["signIn.emailLabel"], { exact: true }).fill(NEWCOMER);
    await page.getByLabel(en["createAccount.phone"], { exact: true }).fill("216-555-0100");
    const before = await outboxCount(request, NEWCOMER);
    await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
    const code = await waitForSignInCode(request, NEWCOMER, before);
    await page.getByLabel(en["signIn.codeLabel"]).fill(code);
    await page.getByRole("button", { name: en["createAccount.confirm"], exact: true }).click();

    await expect(page).toHaveURL(at("/"));
    await expectSignedIn(page);
  });
});

test.describe("AC15 (issue 267) — on a sign-in or Create Account page, the header's Sign in keeps the page being returned to", () => {
  test("AC15: a member who opens the header's Sign in on /menu, follows it to Create Account, then opens the header's Sign in there and signs in, lands on /menu", async ({ page, request }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the Create Account pane hides the header's Sign in below lg");
    await page.goto("/menu");
    await openHeaderSignIn(page, testInfo);
    await page.getByRole("main").getByRole("link", { name: en["supperClub.createAccount"], exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/supper-club/create-account");

    await openHeaderSignIn(page, testInfo);
    await signInHere(page, request, ERIC);

    await expect(page).toHaveURL(at("/menu"));
    await expectSignedIn(page);
  });
});

test.describe("AC8 (issue 267) — signed in, / is the landing", () => {
  test("AC8: signed in, / answers 200 at /, with no redirect", async ({ page, request }) => {
    await signIn(page, request, ERIC);

    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    expect(response?.request().redirectedFrom()).toBeNull();
    await expect(page).toHaveURL(at("/"));
  });
});

test.describe("AC12 (issue 267) — the old already addresses are gone", () => {
  for (const path of ["/supper-club/already", "/csa/already"]) {
    test(`AC12: ${path} answers 404 itself, with no redirect`, async ({ page }) => {
      // A current season, so /csa itself answers: a redirect there could not pass for a missing page.
      await runSeed("summer-2027", e2eDatabaseUrl());

      const response = await page.goto(path);

      expect(response?.request().redirectedFrom()).toBeNull();
      expect(response?.status()).toBe(404);
    });
  }
});
