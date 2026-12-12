// Issue 55, AC2: the choices survive the round trip in a real browser, cookies through redirects, on
// desktop and mobile. Issue 77: that round trip now runs through the Supper Club page's panes, and what
// only a browser can show lives here: the pane's place and width, what each width hides. Each test
// starts from an emptied e2e database with the `members` seed (fixtures.ts), and these add the
// `supper-club` seed. Controls are found by role and the catalog's wording (`en`, and `t` for strings with values); the
// seed's own names (AC14, and `menu`'s "Omnivore") and the paths a criterion names stay typed. A line is asserted by its
// catalog line only where the page picks it (the refused or failed card, a wrong code, the signed-in line); amounts are values. Issue 56: a pick changing the words, the
// client stopping an unticked pay, a card refused before it is sent, and a paid signup, on the fake,
// through CardEntry's test field; a decline is proven in Vitest, because e2e cannot force one from the
// browser (DEC-023).
import type { APIRequestContext, Locator, Page, TestInfo } from "@playwright/test";
import { runSeed } from "../db/seed.js";
import { createClient } from "../src/adapters/pg-connect.js";
import { PostgresRepository } from "../src/adapters/postgres-repository.js";
import { SQUARE_SANDBOX_VALUES } from "../src/adapters/square-payments.js";
import { createTranslator } from "../src/i18n.js";
import { en } from "../src/messages/en.js";
import { requireSupperClub } from "../src/products.js";
import { e2eDatabaseUrl } from "./database";
import { expect, expectSignedIn, headerMenu, outboxCount, signOut, test, waitForSignInCode } from "./fixtures";

const ERIC = "eric@ocf.xx";
// The `members` seed's name for ERIC (db/seeds/members.ts).
const ERIC_NAME = "Eric Stoffer";
const NEWCOMER = "new@ocf.xx";

const CREATE_PANE = "/supper-club/create-account";
const SIGN_IN_PANE = "/supper-club/sign-in";
const BACK_TO_CHOICES = en["supperClub.backToChoices"];
const DONE_TITLE = en["supperClub.done.title"];
const SOLD_OUT_TITLE = en["supperClub.soldOut.title"];

const t = createTranslator("en");

const onPath = (path: string) => (url: URL) => url.pathname === path;

/** JoinPage's left column: the first of the two sections the page's main holds (app/supper-club/join-page.tsx). */
const leftColumn = (page: Page) => page.getByRole("main").locator(":scope > section").first();
/** "Back to your choices" by role and name, hidden ones included, so a check that it is hidden finds it hidden rather than absent. */
const backToChoicesLink = (page: Page) => page.getByRole("main").getByRole("link", { name: BACK_TO_CHOICES, exact: true, includeHidden: true });

// Portioned for 2, which is not the default: the seed puts Portioned for 4 first.
// The prices are the seed's; "a week" is the catalog's.
const aWeek = (price: string) => t("supperClub.price", { price });
const size = (page: Page) => page.getByRole("radio", { name: aWeek("$42") });
// Omnivore, which is not the default: the seed puts Herbivore first (issue 325).
const menu = (page: Page) => page.getByRole("radio", { name: /Omnivore/ });

const pressCreateAccount = (page: Page) => page.getByRole("button", { name: en["supperClub.createAccount"], exact: true }).click();
const pressSignIn = (page: Page) => page.getByRole("button", { name: en["home.signIn"], exact: true }).click();
/** The header's Sign in a width shows (issue 98): the banner holds two, in the bar and at the drawer's foot. */
const headerSignIn = (page: Page) => page.getByRole("banner").getByRole("link", { name: en["home.signIn"], exact: true }).filter({ visible: true });
const inMain = (page: Page, name: string) => page.getByRole("main").getByRole("link", { name, exact: true });

/** The innermost section holding `text`: the card it sits in. */
const cardHolding = (page: Page, text: string) => page.locator("section").filter({ hasText: text }).last();
const joinCard = (page: Page) => cardHolding(page, en["supperClub.joinTitle"]);
const paneCard = (page: Page, heading: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: heading, exact: true }) }).last();

const desktopOnly = (testInfo: TestInfo) => test.skip(testInfo.project.name !== "desktop", "lg and wider");
const phoneOnly = (testInfo: TestInfo) => test.skip(testInfo.project.name !== "mobile", "below lg");

/** Picks the choices that are not the defaults, so nothing but the round trip can bring them back. */
async function pickChoices(page: Page): Promise<void> {
  await page.goto("/supper-club");
  await size(page).check();
  await menu(page).check();
}

async function expectChoicesKept(page: Page): Promise<void> {
  await expect(page).toHaveURL(onPath("/supper-club"));
  await expect(size(page)).toBeChecked();
  await expect(menu(page)).toBeChecked();
}

async function fillAccountDetails(page: Page, email: string): Promise<void> {
  await page.getByLabel(en["createAccount.firstName"]).fill("New");
  await page.getByLabel(en["createAccount.lastName"]).fill("Comer");
  await page.getByLabel(en["signIn.emailLabel"], { exact: true }).fill(email);
  await page.getByLabel(en["createAccount.phone"], { exact: true }).fill("216-555-0100");
}

/** On the email step: asks for ERIC's code, and returns it once it reaches the outbox. */
async function askForCode(page: Page, request: APIRequestContext): Promise<string> {
  await page.getByLabel(en["signIn.emailLabel"]).fill(ERIC);
  const before = await outboxCount(request, ERIC);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  await expect(page).toHaveURL(onPath(`${SIGN_IN_PANE}/code`));
  return waitForSignInCode(request, ERIC, before);
}

async function enterSignInCode(page: Page, code: string): Promise<void> {
  await page.getByLabel(en["signIn.codeLabel"]).fill(code);
  await page.getByRole("button", { name: en["signIn.submitCode"], exact: true }).click();
}

const signedInAs = (name: string, email: string) => t("supperClub.signedInAsNamed", { name, email });
const testCard = (page: Page) => page.getByRole("textbox", { name: en["supperClub.testCard"] });
const consent = (page: Page) => page.getByRole("checkbox");
const joinAndPay = (page: Page, price: string) => page.getByRole("button", { name: t("supperClub.joinAndPay", { price }), exact: true });

const REFUSED_CARD = "refused";
// Exact, because the decline notice ends in the same words and is a different message.
const cardRefusal = (page: Page) => page.getByText(en["supperClub.cardRefused"], { exact: true });
// CardEntry picks between the failed line and the refused line (components/ui/card-entry.tsx).
const cardFailure = (page: Page) => page.getByText(en["supperClub.cardFailed"], { exact: true });

/** Signs ERIC in from the page with the non-default picks, so section 4 shows. */
async function signedIn(page: Page, request: APIRequestContext): Promise<void> {
  await pickChoices(page);
  await pressSignIn(page);
  await enterSignInCode(page, await askForCode(page, request));
  await expectChoicesKept(page);
}

async function pay(page: Page, card: string = SQUARE_SANDBOX_VALUES.cardNonceOk): Promise<void> {
  await testCard(page).fill(card);
  await consent(page).check();
  await joinAndPay(page, "$42").click();
}

/** Counts the pay form's POSTs from here on; pay stopping in the browser leaves it at 0. */
function countPayPosts(page: Page): () => number {
  let posts = 0;
  page.on("request", (sent) => {
    if (sent.method() === "POST" && new URL(sent.url()).pathname === "/supper-club") posts += 1;
  });
  return () => posts;
}

/** Another member's paid signup, and a cap of one: the Supper Club fills while this member is on the page. */
async function theLastSpotGoes(): Promise<void> {
  const url = e2eDatabaseUrl();
  const repo = new PostgresRepository(url);
  const client = createClient(url);
  await client.connect();
  try {
    const product = await requireSupperClub(repo);
    const other = await repo.createMember({ email: "other@ocf.xx" });
    const { ledgerId, amountCents } = await repo.savePendingSignup({
      memberId: other.id,
      productId: product.id,
      choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no option"])),
      firstChargeCents: 7400,
      weeklyCents: 7400,
      pickupDate: "2027-01-10",
      consentText: "I agree.",
      consentAt: new Date(),
    });
    await repo.confirmSignupRows(ledgerId, "PAYMENT_OTHER", amountCents, new Date());
    await client.query("update products set cap = 1 where id = $1", [product.id]);
  } finally {
    await client.end();
    await repo.close();
  }
}

test.beforeEach(async () => {
  await runSeed("supper-club", e2eDatabaseUrl());
});

test('AC14: the Supper Club page shows the seed\'s names: "How many people?", "Portioned for 2", "Portioned for 4", "Which menu?"', async ({ page }) => {
  await page.goto("/supper-club");
  for (const [n, name] of [[1, "How many people"], [2, "Which menu"]] as const) {
    await expect(page.getByRole("group", { name: t("supperClub.pickerLegend", { n, name }) })).toBeVisible();
  }
  await expect(page.getByRole("radio", { name: /^Portioned for 2/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Portioned for 4/ })).toBeVisible();
});

// Issue 102, AC6: Lenny's sizes and prices reach the page through the seed alone.
test('AC6 (issue 102): the size choices read "Portioned for 2" at $42 a week and "Portioned for 4" at $74 a week', async ({ page }) => {
  await page.goto("/supper-club");
  const sizeAt = (name: RegExp, price: string) => page.getByRole("radio", { name }).and(page.getByRole("radio", { name: aWeek(price) }));
  await expect(sizeAt(/^Portioned for 2/, "$42")).toBeVisible();
  await expect(sizeAt(/^Portioned for 4/, "$74")).toBeVisible();
});

test("AC1, AC9: Create an account opens the pane, a confirmed code lands back on the Supper Club page, signed in, the choices still picked", async ({ page, request }) => {
  await pickChoices(page);
  await pressCreateAccount(page);
  await expect(page).toHaveURL(onPath(CREATE_PANE));

  await fillAccountDetails(page, NEWCOMER);
  const before = await outboxCount(request, NEWCOMER);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  await expect(page).toHaveURL(onPath(`${CREATE_PANE}/code`));

  const code = await waitForSignInCode(request, NEWCOMER, before);
  await page.getByLabel(en["signIn.codeLabel"]).fill(code);
  await page.getByRole("button", { name: en["createAccount.confirm"], exact: true }).click();

  await expectChoicesKept(page);
  await expect(page.getByText(signedInAs("New Comer", NEWCOMER))).toBeVisible();
});

test("AC2, AC9: Sign in opens the pane, a code lands back on the Supper Club page, signed in, the choices still picked", async ({ page, request }) => {
  await pickChoices(page);
  await pressSignIn(page);
  await expect(page).toHaveURL(onPath(SIGN_IN_PANE));

  await enterSignInCode(page, await askForCode(page, request));

  await expectChoicesKept(page);
  await expect(page.getByText(signedInAs(ERIC_NAME, ERIC))).toBeVisible();
});

test("AC3: at lg the pane stands where the Join card stood, at its width, beside the left column", async ({ page, request }, testInfo) => {
  desktopOnly(testInfo);
  await pickChoices(page);
  const join = (await joinCard(page).boundingBox())!;

  const expectInPlace = async (card: Locator) => {
    await expect(leftColumn(page)).toBeVisible();
    // The Join card's pickers are gone: the pane stands in its place.
    await expect(page.getByRole("radio")).toHaveCount(0);
    const box = await card.boundingBox();
    expect(box?.x).toBeCloseTo(join.x, 0);
    expect(box?.width).toBeCloseTo(join.width, 0);
  };

  await pressSignIn(page);
  await expect(page).toHaveURL(onPath(SIGN_IN_PANE));
  await expectInPlace(paneCard(page, en["signIn.title"]));

  await page.goto(CREATE_PANE);
  await expectInPlace(paneCard(page, en["createAccount.title"]));

  await page.goto(SIGN_IN_PANE);
  await askForCode(page, request);
  await expectInPlace(paneCard(page, en["signIn.codeTitle"]));
});

test("AC5: on the sign-in pane the header's Sign in is marked current, and from the code step returns to the email step", async ({ page, request }, testInfo) => {
  desktopOnly(testInfo);
  await page.goto("/supper-club");
  await expect(headerSignIn(page)).not.toHaveAttribute("aria-current", "page");

  await page.goto(SIGN_IN_PANE);
  await expect(headerSignIn(page)).toHaveAttribute("aria-current", "page");

  await askForCode(page, request);
  await expect(headerSignIn(page)).toHaveAttribute("aria-current", "page");
  await headerSignIn(page).click();

  await expect(page).toHaveURL(onPath(SIGN_IN_PANE));
  // The email step: one field, the email, and no code field.
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(1);
});

test("AC6: Back to your choices leaves either pane for the Supper Club page, the choices still picked", async ({ page }, testInfo) => {
  desktopOnly(testInfo);
  await pickChoices(page);
  await pressSignIn(page);
  // The link AC11 finds hidden below lg is this control, shown here.
  await expect(backToChoicesLink(page)).toBeVisible();
  await inMain(page, BACK_TO_CHOICES).click();
  await expectChoicesKept(page);

  await pressCreateAccount(page);
  await inMain(page, BACK_TO_CHOICES).click();
  await expectChoicesKept(page);
});

test("AC7: the closing lines switch panes, and the choices survive the switch to the end of the flow", async ({ page, request }) => {
  await pickChoices(page);
  await pressSignIn(page);

  await inMain(page, en["supperClub.createAccount"]).click();
  await expect(page).toHaveURL(onPath(CREATE_PANE));
  await inMain(page, en["home.signIn"]).click();
  await expect(page).toHaveURL(onPath(SIGN_IN_PANE));

  await enterSignInCode(page, await askForCode(page, request));
  await expectChoicesKept(page);
});

test("AC7: on the full pages the closing lines go to the full pages", async ({ page }) => {
  await page.goto("/sign-in");
  await inMain(page, en["supperClub.createAccount"]).click();
  await expect(page).toHaveURL(onPath("/create-account"));
  await inMain(page, en["home.signIn"]).click();
  await expect(page).toHaveURL(onPath("/sign-in"));
});

test("AC8: field errors stay in the pane with the form refilled", async ({ page }) => {
  await page.goto(CREATE_PANE);
  await fillAccountDetails(page, "not-an-email");
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();

  await expect(page).toHaveURL(onPath(CREATE_PANE));
  await expect(page.getByText(en["createAccount.error.email"])).toBeVisible();
  await expect(page.getByLabel(en["createAccount.firstName"])).toHaveValue("New");
});

test("AC8: a resent code and a wrong code stay in the pane", async ({ page }) => {
  await page.goto(CREATE_PANE);
  await fillAccountDetails(page, NEWCOMER);
  await page.getByRole("button", { name: en["signIn.sendCode"] }).click();
  await expect(page).toHaveURL(onPath(`${CREATE_PANE}/code`));

  await page.getByLabel(en["signIn.codeLabel"]).fill("000000");
  await page.getByRole("button", { name: en["createAccount.confirm"], exact: true }).click();
  await expect(page).toHaveURL(onPath(`${CREATE_PANE}/code`));
  await expect(page.getByText(en["signIn.invalidCode"])).toBeVisible();

  // The whole URL, not onPath, which ignores the query: resend redirects to the path it is already on, so
  // the query, `?error=invalid` gone and `?sent=1` come (issue 101, AC2), is the only sign it finished.
  await page.getByRole("button", { name: en["signIn.resend"] }).click();
  await expect(page).toHaveURL(`${CREATE_PANE}/code?sent=1`);
  await expect(page.getByText(en["signIn.invalidCode"])).toHaveCount(0);
});

test("AC11: below lg a pane page is the card alone, centred at card width, with no left column, back link or header Sign in", async ({ page }, testInfo) => {
  phoneOnly(testInfo);
  // 375 is the phone, where a card fills the gutters; 768 is tablet, which uses mobile.
  for (const width of [375, 768]) {
    await page.setViewportSize({ width, height: 900 });

    for (const [path, heading] of [
      [CREATE_PANE, en["createAccount.title"]],
      [SIGN_IN_PANE, en["signIn.title"]],
    ] as const) {
      await page.goto(path);
      await expect(leftColumn(page)).toBeHidden();
      await expect(backToChoicesLink(page)).toBeHidden();
      await expect(headerSignIn(page)).toBeHidden();

      const box = (await paneCard(page, heading).boundingBox())!;
      expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
      expect(box.width).toBeCloseTo(Math.min(376, width - 32), 0);
    }
  }
});

// Issue 98: below lg the header's Sign in is in the drawer, at its foot, as Sign out is for a member.
test("AC11: below lg the Supper Club page itself keeps its left column and header Sign in", async ({ page }, testInfo) => {
  phoneOnly(testInfo);
  await page.goto("/supper-club");
  await expect(leftColumn(page)).toBeVisible();
  await headerMenu(page).click();
  const drawerLinks = page.getByRole("banner").locator("details[data-menu-drawer]").getByRole("link");
  await expect(drawerLinks.last()).toHaveAccessibleName(en["home.signIn"]);
  await expect(drawerLinks.last()).toBeVisible();
  await expect(headerSignIn(page)).toBeVisible();
});

test("AC1 (issue 56): signed in, section 4 sits in the same card under section 3, the checkbox unticked", async ({ page, request }) => {
  await signedIn(page, request);
  const card = joinCard(page);
  await expect(card.getByText(signedInAs(ERIC_NAME, ERIC))).toBeVisible();
  await expect(card.getByText(t("supperClub.paymentLegend", { n: 4 }))).toBeVisible();
  await expect(card.getByRole("checkbox")).toHaveCount(1);
  await expect(card.getByRole("textbox", { name: en["supperClub.testCard"] })).toHaveCount(1);
  await expect(card.getByText("$42", { exact: true }).first()).toBeVisible();
  await expect(consent(page)).not.toBeChecked();
  await expect(joinAndPay(page, "$42")).toBeVisible();
});

test("AC2 (issue 56): a changed pick updates the price panel, the checkbox sentence and the button, with no new page", async ({ page, request }) => {
  await signedIn(page, request);
  const url = page.url();
  await page.getByRole("radio", { name: aWeek("$74") }).check();

  await expect(joinAndPay(page, "$74")).toBeVisible();
  await expect(consent(page)).toHaveAccessibleName(/\$74/);
  // The price panel's amount: exact, so the radio's "$74 a week" is not it.
  await expect(page.getByText("$74", { exact: true }).first()).toBeVisible();
  expect(page.url()).toBe(url);
});

// Issue 63: only a browser can show what a link in a label does when it is clicked.
const LEGAL_LINKS = [
  [en["supperClub.consentTerms"], "/terms"],
  [en["supperClub.consentPrivacy"], "/privacy"],
] as const;

/**
 * `next dev` reloads every open tab the first time it compiles a route, which a built app never does. Left to
 * the click, that reload would wipe the card entry here, and would hide a link that ticks the box.
 */
async function compileFirst(request: APIRequestContext, path: string): Promise<void> {
  expect((await request.get(path)).ok()).toBe(true);
}

/** Clicks the sentence's link, checks the page opened in a new tab, and closes that tab. */
async function openInNewTab(page: Page, name: string, path: string): Promise<void> {
  const link = inMain(page, name);
  await expect(link).toBeVisible();
  const opened = page.context().waitForEvent("page");
  await link.click();
  const tab = await opened;
  await expect(tab).toHaveURL(onPath(path));
  await tab.close();
}

for (const [name, path] of LEGAL_LINKS) {
  test(`AC6 (issue 63): "${name}" opens ${path} in a new tab, and the card entry and the tick stay as they were`, async ({ page, request }) => {
    await compileFirst(request, path);
    await signedIn(page, request);
    await testCard(page).fill(SQUARE_SANDBOX_VALUES.cardNonceOk);
    await consent(page).check();

    await openInNewTab(page, name, path);

    await expect(page).toHaveURL(onPath("/supper-club"));
    await expect(testCard(page)).toHaveValue(SQUARE_SANDBOX_VALUES.cardNonceOk);
    await expect(consent(page)).toBeChecked();
  });

  test(`AC6 (issue 63): clicking "${name}" does not tick the box`, async ({ page, request }) => {
    await compileFirst(request, path);
    await signedIn(page, request);

    await openInNewTab(page, name, path);

    await expect(consent(page)).not.toBeChecked();
  });
}

test("AC4 (issue 56): pay with the box unticked stays on the page and says why", async ({ page, request }) => {
  await signedIn(page, request);
  await testCard(page).fill(SQUARE_SANDBOX_VALUES.cardNonceOk);
  await joinAndPay(page, "$42").click();

  await expect(page.getByText(en["supperClub.consentError"])).toBeVisible();
  await expect(page).toHaveURL(onPath("/supper-club"));
  await expect(size(page)).toBeChecked();
});

test("AC11 (issue 56): pay is disabled while the action runs, so a double-click sends one token", async ({ page, request }) => {
  await signedIn(page, request);
  await testCard(page).fill(SQUARE_SANDBOX_VALUES.cardNonceOk);
  await consent(page).check();

  let posts = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(onPath("/supper-club"), async (route) => {
    if (route.request().method() === "POST") {
      posts += 1;
      await held;
    }
    await route.continue();
  });

  const button = joinAndPay(page, "$42");
  try {
    await button.dblclick();
    await expect(button).toBeDisabled();
  } finally {
    release();
  }
  await expect(page).toHaveURL(onPath("/supper-club/done"));
  expect(posts).toBe(1);
});

// The test field stands in for Square's form: an empty one is `tokenize` throwing, and the value `refused` is
// the `TokenizationError` Square throws for a card it rejects. Square's script failing to load and a real
// throw cannot be reached from here: the e2e server always draws the test field.
test("AC1 (issue 56): a card form that gives no token shows the failure in the field's place, and pay stops there", async ({ page, request }) => {
  await signedIn(page, request);
  await consent(page).check();
  const posts = countPayPosts(page);

  await joinAndPay(page, "$42").click();

  await expect(cardFailure(page)).toBeVisible();
  await expect(testCard(page)).toHaveCount(0);
  await expect(page).toHaveURL(onPath("/supper-club"));
  expect(posts()).toBe(0);
});

test("AC1 (issue 56): a card Square refuses keeps the field, says so under it and submits nothing, and a good card then pays", async ({ page, request }) => {
  await signedIn(page, request);
  const posts = countPayPosts(page);

  await pay(page, REFUSED_CARD);

  await expect(cardRefusal(page)).toBeVisible();
  await expect(testCard(page)).toBeVisible();
  const field = (await testCard(page).boundingBox())!;
  expect((await cardRefusal(page).boundingBox())!.y).toBeGreaterThanOrEqual(field.y + field.height);
  await expect(cardFailure(page)).toHaveCount(0);
  await expect(page).toHaveURL(onPath("/supper-club"));
  await expect(page.getByRole("checkbox")).toBeChecked();
  expect(posts()).toBe(0);

  // Retyping does not clear it: it stays until the next pay.
  await testCard(page).fill(SQUARE_SANDBOX_VALUES.cardNonceOk);
  await expect(cardRefusal(page)).toBeVisible();

  await pay(page);
  await expect(page).toHaveURL(onPath("/supper-club/done"));
});

test("AC1 (issue 56): a refusal lasts until the next pay, and an empty field then still shows the failure in the field's place", async ({ page, request }) => {
  await signedIn(page, request);
  const posts = countPayPosts(page);

  await pay(page, REFUSED_CARD);
  await expect(cardRefusal(page)).toBeVisible();

  await pay(page, "");

  await expect(cardFailure(page)).toBeVisible();
  await expect(cardRefusal(page)).toHaveCount(0);
  await expect(testCard(page)).toHaveCount(0);
  await expect(page).toHaveURL(onPath("/supper-club"));
  expect(posts()).toBe(0);
});

test("AC8, AC13 (issue 56): at lg a paid signup opens the confirmation in the right pane, the left column beside it", async ({ page, request }, testInfo) => {
  desktopOnly(testInfo);
  await signedIn(page, request);
  const join = (await joinCard(page).boundingBox())!;
  await pay(page);

  await expect(page).toHaveURL(onPath("/supper-club/done"));
  await expect(leftColumn(page)).toBeVisible();
  const box = (await page.locator("section").filter({ hasText: DONE_TITLE }).last().boundingBox())!;
  expect(box.x).toBeCloseTo(join.x, 0);
  await expectSignedIn(page);
});

test("AC8, AC13 (issue 56): below lg a paid signup shows the confirmation alone", async ({ page, request }, testInfo) => {
  phoneOnly(testInfo);
  await signedIn(page, request);
  await pay(page);

  await expect(page).toHaveURL(onPath("/supper-club/done"));
  await expect(leftColumn(page)).toBeHidden();
  await expectSignedIn(page);
});

test("AC5 (issue 56), AC9 (issue 97): a member with a box who opens /supper-club stays on it, with the already card, which has no \"Go to your account\"", async ({ page, request }) => {
  await signedIn(page, request);
  await pay(page);
  await expect(page).toHaveURL(onPath("/supper-club/done"));

  await page.goto("/supper-club");
  await expect(page).toHaveURL(onPath("/supper-club"));
  await expect(page.getByRole("main").locator('a[href="/account"]')).toHaveCount(0);
});

// Issue 267, AC2: an active member signed out on /supper-club lands back on it from either Sign in: the header's, through the
// pane with the page as `returnTo`, and the card's, through the continue route that holds the picks. The already card's link
// to /account/weeks is waited for first, in the page's main: the old already page held the same link, so the address is read
// only once a page has drawn it.
test("AC2 (issue 267): an active member signed out on /supper-club lands on /supper-club from the header's Sign in and from the card's", async ({ page, request }, testInfo) => {
  await signedIn(page, request);
  await pay(page);
  await expect(page).toHaveURL(onPath("/supper-club/done"));
  const expectBackOnSupperClub = async () => {
    await expect(page.getByRole("main").locator('a[href="/account/weeks"]').filter({ visible: true })).toHaveCount(1);
    await expect(page).toHaveURL(onPath("/supper-club"));
    await expectSignedIn(page);
  };

  await signOut(page);
  await expect(page).toHaveURL(onPath("/"));
  await page.goto("/supper-club");
  if (testInfo.project.name === "mobile") await headerMenu(page).click();
  await headerSignIn(page).click();
  await enterSignInCode(page, await askForCode(page, request));
  await expectBackOnSupperClub();

  await signOut(page);
  await expect(page).toHaveURL(onPath("/"));
  await page.goto("/supper-club");
  await pressSignIn(page);
  await enterSignInCode(page, await askForCode(page, request));
  await expectBackOnSupperClub();
});

test("AC3, AC9 (issue 57): the last spot goes while a member is on the page: pay lands on the sold-out card and its notice, where the Join card stood, beside or after the farm copy", async ({ page, request }) => {
  await signedIn(page, request);
  const join = (await joinCard(page).boundingBox())!;
  await theLastSpotGoes();

  await pay(page);

  await expect(page).toHaveURL((url) => url.pathname === "/supper-club" && url.searchParams.get("payError") === "soldout");
  // Scoped to main, where the notice is: the page holds a second alert outside it.
  await expect(page.locator("main").getByRole("alert")).toHaveCount(1);
  // The Join card's controls are gone: its pickers and its pay button.
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(leftColumn(page)).toBeVisible();
  const card = (await cardHolding(page, SOLD_OUT_TITLE).boundingBox())!;
  expect(card.x).toBeCloseTo(join.x, 0);
  expect(card.width).toBeCloseTo(join.width, 0);
});

// Issue 322, AC2, as issue 331 left it: the photo is drawn whole at its file's own proportions, as e2e/csa.spec.ts checks
// the CSA's photos. Under Vitest an imported photo has a stand-in size; only a real build puts the file's width and height on
// the element. The copy the browser receives is sized to its column (issue 331, e2e/photos.spec.ts).
test("AC2 (issue 322): the photo on /supper-club is drawn whole at its file's proportions", async ({ page }) => {
  await page.goto("/supper-club");
  const photos = page.getByRole("main").getByRole("img");
  await expect(photos).toHaveCount(1);
  const photo = photos.first();
  // The file has arrived and decoded: a photo the browser cannot show has a natural width of 0.
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  // The file's own width and height, which the build reads from the file and Photo puts on the element.
  const file = { width: Number(await photo.getAttribute("width")), height: Number(await photo.getAttribute("height")) };
  // Drawn whole: the box the photo stands in has the file's proportions, within a pixel of rounding either way.
  const box = await photo.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs((box?.width ?? 0) * file.height - (box?.height ?? 0) * file.width)).toBeLessThanOrEqual(file.width + file.height);
});

// Issue 322, AC7: the jump button below lg. Found by its role and its `#join` address, which the criterion names.
const jumpToJoin = (page: Page) => page.getByRole("main").getByRole("link", { includeHidden: true }).and(page.locator('[href="#join"]'));
const joinCardTitle = (page: Page) => joinCard(page).getByText(en["supperClub.joinTitle"], { exact: true });

test("AC7 (issue 322): below lg, pressing the jump button brings the join card's title into view", async ({ page }, testInfo) => {
  phoneOnly(testInfo);
  await page.goto("/supper-club");
  await expect(joinCardTitle(page)).not.toBeInViewport();
  await expect(jumpToJoin(page)).toBeVisible();

  await jumpToJoin(page).click();

  await expect(joinCardTitle(page)).toBeInViewport();
});

test("AC7 (issue 322): at lg the jump button is on the page but not shown", async ({ page }, testInfo) => {
  desktopOnly(testInfo);
  await page.goto("/supper-club");
  await expect(jumpToJoin(page)).toHaveCount(1);
  await expect(jumpToJoin(page)).toBeHidden();
});
