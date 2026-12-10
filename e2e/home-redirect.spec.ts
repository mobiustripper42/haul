// Issue 97: `/` is no longer the developer placeholder; issue 98 ends its redirect to /supper-club: signed out, `/` is the
// landing page, on desktop and mobile. Issue 98's AC1, that it answers 200, only a real request shows; what the page holds
// is the unit test's (app/page.test.ts), and here only its two links, inside `<main>`, since the signed-out header carries
// the same two. The landing page reads the current season, so that test adds the `summer-2027` seed; it runs on the real
// clock, so it holds through that seed's last pickup date (2027-10-31). Issue 97's AC2's landings, /account for every member since issue 260 (AC10), follow the redirect with the session cookie set, which only a browser does:
// the code and link sign-ins are in sign-in.spec.ts, a turned-away /admin in admin-members.spec.ts,
// and Create Account here. Each test starts from an emptied e2e database with the `members` and
// `supper-club` seeds (fixtures.ts). Controls are found by role and the English wording in `en`.
import { runSeed } from "../db/seed.js";
import { en } from "../src/messages/en.js";
import { e2eDatabaseUrl } from "./database";
import { expect, expectOnAccount, outboxCount, test, waitForSignInCode } from "./fixtures";

const NEWCOMER = "new@ocf.xx";

const onPath = (path: string) => (url: URL) => url.pathname === path;

test("AC1 (issue 98): signed out, / answers 200, not a redirect, and its main holds a link to /supper-club and a link to /csa", async ({ page, request }) => {
  await runSeed("summer-2027", e2eDatabaseUrl());
  const response = await request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(200);

  await page.goto("/");
  await expect(page).toHaveURL(onPath("/"));
  for (const href of ["/supper-club", "/csa"]) await expect(page.getByRole("main").locator(`a[href="${href}"]`).first()).toBeAttached();
});

test("AC2, AC10 (issue 260): creating an account at /create-account ends on /account, signed in", async ({ page, request }) => {
  await page.goto("/create-account");
  await page.getByLabel(en["createAccount.firstName"]).fill("New");
  await page.getByLabel(en["createAccount.lastName"]).fill("Comer");
  await page.getByLabel(en["signIn.emailLabel"], { exact: true }).fill(NEWCOMER);
  await page.getByLabel(en["createAccount.phone"], { exact: true }).fill("216-555-0100");
  const before = await outboxCount(request, NEWCOMER);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  await expect(page).toHaveURL(onPath("/create-account/code"));

  const code = await waitForSignInCode(request, NEWCOMER, before);
  await page.getByLabel(en["signIn.codeLabel"]).fill(code);
  await page.getByRole("button", { name: en["createAccount.confirm"], exact: true }).click();

  await expectOnAccount(page);
});
