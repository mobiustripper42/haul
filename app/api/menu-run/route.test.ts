// Issue 141, AC1 and AC2: the menu run's cron route, `GET` with the composition root mocked over the fakes, as
// app/api/charge-run/route.test.ts drives the charge run's, and the real menu run underneath: `runMenuRun` is wrapped,
// not replaced, so what the route hands it can be read. The run's own cases are src/menu-run.test.ts's, and the cron
// check's edge cases app/api/cron-auth.test.ts's: here one accepted and one refused case go through the route, and the
// run fires once over a week whose email is due and a week with no menu, so the event the route is declared to record
// (app/audit-entry-points.ts) is the one it records. The clock is pinned with fake Date.
//
// Issue 340: every authorized firing also records one menu_run event, its report or its error. Tests about the run's
// own events read them without it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "@core/adapters/fake-email.js";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import { MENU_RUN_ACTOR, menuEmailWeekday, runMenuRun, type MenuRunReport } from "@core/menu-run.js";
import type { ProductWithOptions } from "@core/products.js";
import { errorFields } from "@core/record-event.js";
import { MENUS, SIZES } from "../../admin/subscribers-fixture";
import { authorizedCron } from "../cron-auth";
import { GET } from "./route";

const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  email: undefined as unknown as import("@core/adapters/fake-email.js").FakeEmail,
}));

vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => services.email,
  getSiteUrl: () => SITE_URL,
  getSessionSecret: () => SESSION_SECRET,
  // The real reading of the env, so the route meets the throw a bad MENU_EMAIL_WEEKDAY gives.
  getMenuEmailWeekday: () => menuEmailWeekday({ MENU_EMAIL_WEEKDAY: process.env.MENU_EMAIL_WEEKDAY }),
}));
vi.mock("@core/menu-run.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("@core/menu-run.js")>();
  return { ...real, runMenuRun: vi.fn(real.runMenuRun) };
});
vi.mock("../cron-auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("../cron-auth")>();
  return { ...real, authorizedCron: vi.fn(real.authorizedCron) };
});

const SECRET = "cron-secret-0123456789abcdefghij";
const SAME_LENGTH = "cron-secret-0123456789abcdefghiJ";
const SESSION_SECRET = "test-session-secret-that-is-long-enough-0123456789";
// With a trailing slash, so the links show they were joined with one slash.
const SITE_URL = "https://members.example.test/";
/** Thursday January 14, 15:00 in Cleveland: January 17's email day with MENU_EMAIL_WEEKDAY 4. */
const RUN_AT = new Date("2027-01-14T20:00:00.000Z");
const WEEK = "2027-01-17";
const NEXT = "2027-01-24";

let product: ProductWithOptions;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: RUN_AT });
  services.repo = new InMemoryRepository();
  services.email = new FakeEmail();
  product = services.repo.addProduct({
    name: "Supper Club",
    cap: 50,
    firstPickupDate: "2027-01-03",
    cutoffWeekday: 1,
    cutoffTime: "24:00:00",
    optionTypes: [SIZES, { ...MENUS, menuTexts: true }],
  });
  vi.mocked(runMenuRun).mockClear();
  vi.mocked(authorizedCron).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fire = (authorization?: string): Promise<Response> =>
  GET(new Request("http://localhost/api/menu-run", authorization === undefined ? {} : { headers: { authorization } }));

/** January 17 holds a menu and one paid box; January 24 holds none; Lenny is an admin. */
async function aWeekToSend(): Promise<{ memberEmail: string; adminId: string }> {
  const repo = services.repo;
  const [kind] = await repo.listDishKinds();
  const vegan = product.optionTypes[1]?.options[1]?.id ?? "no vegan";
  const menu = await repo.createMenu({ name: "Autumn harvest", dishes: [{ kindId: kind?.id ?? "no kind", name: "Standard soup", swaps: { [vegan]: "Vegan soup" } }] });
  await repo.assignWeekMenu(product.id, WEEK, menu.id);
  const saved = await repo.saveAccount({ email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "216-555-0100", language: "en" });
  const signup = await repo.savePendingSignup({
    memberId: saved.id,
    productId: product.id,
    choices: Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no such option"])),
    firstChargeCents: 8000,
    weeklyCents: 8000,
    pickupDate: "2027-01-03",
    consentText: "I agree to a weekly charge until I cancel.",
    consentAt: new Date("2026-12-01T15:00:00.000Z"),
  });
  expect(await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_SIGNUP", 8000, new Date("2026-12-01T15:00:00.000Z"))).toBe("confirmed");
  await repo.addLedgerRow(signup.subscriptionId, WEEK, "paid", 8000);
  const lenny = await repo.createMember({ email: "lenny@example.com", role: "admin" });
  return { memberEmail: saved.email, adminId: lenny.id };
}

/** What the route's call resolved to, or what it threw. */
const outcomeOf = (pending: Promise<Response>) =>
  pending.then(
    (response) => ({ returned: response instanceof Response, status: response.status }),
    (error: unknown) => ({ thrown: String(error) }),
  );

describe("AC1 — the secret fires the run", () => {
  it("AC1: with CRON_SECRET and Authorization: Bearer <it>, the run fires once, sends the week's menu and the reminder, records menu_reminder_sent, and the response is 200 with its report as JSON, not cached", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    const { memberEmail, adminId } = await aWeekToSend();
    // Issue 231: January 17 carries a note, so the missing-note reminder, three days out, has nothing to send.
    await services.repo.savePickupWeek(product.id, { weekOf: WEEK, closedAt: null, note: "Bring a cooler bag", firstDay: null, lastDay: null });

    const response = await fire(`Bearer ${SECRET}`);

    expect(runMenuRun).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type") ?? "no content-type").toMatch(/^application\/json\b/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const expected: MenuRunReport = { menuEmail: { weekOf: WEEK, sent: 1 }, reminder: { weeks: [NEXT], sent: 1 }, noteReminder: { weeks: [], sent: 0 } };
    expect(await response.json()).toEqual(expected);
    expect(services.email.sent.map((message) => message.to).sort()).toEqual([memberEmail, "lenny@example.com"]);
    expect(services.repo.events().filter((event) => event.kind !== "menu_run")).toEqual([expect.objectContaining({ kind: "menu_reminder_sent", memberId: adminId })]);
  });

  // Issue 231, AC8: the route records the missing-note reminder's event too (app/audit-entry-points.ts); which weeks
  // count and who is emailed are src/menu-run.test.ts's.
  it("AC8 (issue 231): with January 17 open and no note on it, the run records note_reminder_sent on the admin, and the report lists the week", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    const { adminId } = await aWeekToSend();

    const response = await fire(`Bearer ${SECRET}`);

    expect(((await response.json()) as MenuRunReport).noteReminder).toEqual({ weeks: [WEEK], sent: 1 });
    expect(services.repo.events().filter((event) => event.kind === "note_reminder_sent")).toEqual([
      expect.objectContaining({ kind: "note_reminder_sent", memberId: adminId, detail: { weeks: [WEEK], date: "2027-01-14" } }),
    ]);
  });

  it("AC1: the run is given the app's repository and email, now at the request, the site URL, the Upcoming weeks and Weeks links under it, the env's weekday and the session secret", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");

    await fire(`Bearer ${SECRET}`);

    expect(runMenuRun).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runMenuRun).mock.calls[0]?.[0]).toEqual({
      repo: services.repo,
      email: services.email,
      now: RUN_AT,
      siteUrl: SITE_URL,
      accountWeeksUrl: "https://members.example.test/account/weeks",
      adminWeeksUrl: "https://members.example.test/admin/weeks",
      emailWeekday: 4,
      sessionSecret: SESSION_SECRET,
    });
  });

  it("AC1: anything but the secret is 404, a Response the route returns, and the run never fires", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    await aWeekToSend();

    expect(await outcomeOf(fire(`Bearer ${SAME_LENGTH}`))).toEqual({ returned: true, status: 404 });
    expect(runMenuRun).not.toHaveBeenCalled();
    expect(services.email.sent).toEqual([]);
  });

  it("AC1: the route asks the shared authorizedCron about the request it was given, not a copy of it", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    const request = new Request("http://localhost/api/menu-run", { headers: { authorization: `Bearer ${SAME_LENGTH}` } });

    await GET(request);

    expect(authorizedCron).toHaveBeenCalledWith(request);
  });
});

describe("AC2 — MENU_EMAIL_WEEKDAY", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["not a weekday", "7"],
    ["padded with a zero", "03"],
  ])("AC2: with the secret and MENU_EMAIL_WEEKDAY %s, the route returns a 500 with no body, and the run never fires or sends", async (_what, value) => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", value);
    await aWeekToSend();

    const pending = fire(`Bearer ${SECRET}`);

    expect(await outcomeOf(pending)).toEqual({ returned: true, status: 500 });
    expect(await (await pending).text()).toBe("");
    expect(runMenuRun).not.toHaveBeenCalled();
    expect(services.email.sent).toEqual([]);
  });

  it("AC2: the bearer is checked first: a wrong secret is 404 whatever MENU_EMAIL_WEEKDAY holds", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "not a day");

    expect(await outcomeOf(fire(`Bearer ${SAME_LENGTH}`))).toEqual({ returned: true, status: 404 });
  });

  it("AC2: the weekday is read at each firing: changed to a bad value after a good one, the next firing is 500", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    expect((await fire(`Bearer ${SECRET}`)).status).toBe(200);

    vi.stubEnv("MENU_EMAIL_WEEKDAY", "8");
    expect((await fire(`Bearer ${SECRET}`)).status).toBe(500);
    expect(runMenuRun).toHaveBeenCalledTimes(1);
  });
});

// Issue 340, AC2 and AC8: every authorized firing leaves one menu_run event under the run's actor, keyed on the cron
// path: the report the route answered with, or the error that stopped it, the bad weekday's included. Its Postgres row
// is db/audit-events.test.ts's.
describe("issue 340 — every firing is recorded", () => {
  const firings = () => services.repo.events().filter((event) => event.kind === "menu_run");

  it("AC2 (issue 340): a firing that sends records exactly one menu_run event, on the cron path, under the menu run's actor, with the report it answered", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    await aWeekToSend();

    const report = (await (await fire(`Bearer ${SECRET}`)).json()) as MenuRunReport;

    expect(report.menuEmail.sent).toBe(1);
    expect(firings()).toEqual([{ kind: "menu_run", path: "/api/menu-run", detail: { report }, actor: MENU_RUN_ACTOR }]);
  });

  it("AC2 (issue 340): a firing that sends nothing records its report, and nothing else", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");

    const report = (await (await fire(`Bearer ${SECRET}`)).json()) as MenuRunReport;

    expect([report.menuEmail.sent, report.reminder.sent, report.noteReminder.sent]).toEqual([0, 0, 0]);
    expect(services.email.sent).toEqual([]);
    expect(services.repo.events()).toEqual([{ kind: "menu_run", path: "/api/menu-run", detail: { report }, actor: MENU_RUN_ACTOR }]);
  });

  it("AC8 (issue 340): a run that throws records exactly one menu_run event with the error's errorFields in place of a report, and the route throws the same error", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "4");
    const failure = Object.assign(new Error("connect ECONNREFUSED postgres://haul:hunter2@db/haul"), { code: "ECONNREFUSED" });
    vi.mocked(runMenuRun).mockRejectedValueOnce(failure);

    await expect(fire(`Bearer ${SECRET}`)).rejects.toBe(failure);

    expect(services.repo.events()).toEqual([
      { kind: "menu_run", path: "/api/menu-run", detail: { error: errorFields(failure) }, actor: MENU_RUN_ACTOR },
    ]);
  });

  it("AC8 (issue 340): a bad MENU_EMAIL_WEEKDAY records exactly one menu_run event with the weekday's error, and the route still returns a 500 with no body", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("MENU_EMAIL_WEEKDAY", "7");
    let thrown: unknown;
    try {
      menuEmailWeekday({ MENU_EMAIL_WEEKDAY: "7" });
    } catch (error) {
      thrown = error;
    }

    const pending = fire(`Bearer ${SECRET}`);

    expect(await outcomeOf(pending)).toEqual({ returned: true, status: 500 });
    expect(await (await pending).text()).toBe("");
    expect(services.repo.events()).toEqual([
      { kind: "menu_run", path: "/api/menu-run", detail: { error: errorFields(thrown) }, actor: MENU_RUN_ACTOR },
    ]);
  });
});
