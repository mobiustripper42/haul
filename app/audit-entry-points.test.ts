// Issue 71, AC12 and AC13: every server action and route handler in this repo is declared in
// AUDIT_ENTRY_POINTS with the events it records, or a reason it records none. The checker's own
// rules are proved on fixtures in src/audit-entry-points-check.test.ts; this runs it on the repo.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkAuditEntryPoints, sourcesUnder, type AuditEntryPoints, type Finding } from "@core/audit-entry-points-check.js";
import { AUDIT_EVENT_KINDS } from "@core/ports/repository.js";
import { AUDIT_ENTRY_POINTS } from "./audit-entry-points";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** What a reader of a failing gate needs to do about each finding. */
const explain = ({ kind, name }: Finding): string => {
  switch (kind) {
    case "undeclared":
      return `${name} is a server action or route handler with no entry in AUDIT_ENTRY_POINTS (app/audit-entry-points.ts): add one naming the events it records, or none with a reason`;
    case "stale":
      return `${name} is in AUDIT_ENTRY_POINTS, but its file or export no longer exists: remove or rename the entry`;
    case "unclaimed-kind":
      return `${name} is in AUDIT_EVENT_KINDS, but no entry in AUDIT_ENTRY_POINTS records it`;
    case "untested-kind":
      return `${name}: the entry claims this kind, but its sibling *.test.ts does not call .events() and name the kind as a string`;
    case "inline-use-server":
      return `${name} has a "use server" directive inside a function: move the action into a "use server" file`;
  }
};

describe("AC12 — the check on the real repo", () => {
  it("AC12: every .ts and .tsx file under app/ and src/, run through checkAuditEntryPoints with AUDIT_ENTRY_POINTS and AUDIT_EVENT_KINDS, gives no findings", () => {
    const sources = { ...sourcesUnder(ROOT, "app"), ...sourcesUnder(ROOT, "src") };
    // The scan reached the entry files and their tests, so an empty result is not an empty scan.
    expect(Object.keys(sources)).toEqual(
      expect.arrayContaining(["app/sign-in/actions.ts", "app/sign-in/actions.test.ts", "app/dev/outbox/route.ts"]),
    );

    const findings = checkAuditEntryPoints({ entries: AUDIT_ENTRY_POINTS, kinds: AUDIT_EVENT_KINDS, sources });
    expect(findings.map(explain)).toEqual([]);
  });
});

const ISSUE_56_ENTRIES = ["app/supper-club/actions.ts#joinSupperClub"];

describe("AC13 — the list is exactly these forty-two entries, and issue 56's one", () => {
  /** The entries with each `records` sorted, so the order a kind is listed in does not matter. */
  const normalized = (entries: AuditEntryPoints): AuditEntryPoints =>
    Object.fromEntries(
      Object.entries(entries).map(([key, entry]) => [key, "records" in entry ? { records: [...entry.records].sort() } : entry]),
    );

  it("AC13: AUDIT_ENTRY_POINTS holds exactly the three sign-in actions, the three Create Account actions and the five pane actions (issue 77) with their kinds, and signOut, the dev outbox's GET, the Supper Club continue route's GET and the members spreadsheet's GET (issue 59) with their reasons", () => {
    const entries = Object.fromEntries(Object.entries(AUDIT_ENTRY_POINTS).filter(([key]) => !ISSUE_56_ENTRIES.includes(key)));
    expect(normalized(entries)).toEqual(
      normalized({
        "app/sign-in/actions.ts#requestCode": { records: ["rate_limit_refusal"] },
        "app/sign-in/actions.ts#verifyCode": { records: ["sign_in_by_code", "lock"] },
        "app/sign-in/actions.ts#signInWithLink": { records: ["sign_in_by_link"] },
        "app/sign-in/actions.ts#signOut": { none: "ends the session; writes no data" },
        "app/dev/outbox/route.ts#GET": { none: "dev only; reads" },
        "app/create-account/actions.ts#requestAccountCode": { records: ["rate_limit_refusal"] },
        "app/create-account/actions.ts#verifyAccountCode": { records: ["sign_in_by_code", "lock"] },
        "app/create-account/actions.ts#resendAccountCode": { records: ["rate_limit_refusal"] },
        "app/supper-club/actions.ts#requestPaneCode": { records: ["rate_limit_refusal"] },
        "app/supper-club/actions.ts#verifyPaneCode": { records: ["sign_in_by_code", "lock"] },
        "app/supper-club/actions.ts#requestPaneAccountCode": { records: ["rate_limit_refusal"] },
        "app/supper-club/actions.ts#verifyPaneAccountCode": { records: ["sign_in_by_code", "lock"] },
        "app/supper-club/actions.ts#resendPaneAccountCode": { records: ["rate_limit_refusal"] },
        "app/supper-club/continue/route.ts#GET": { none: "sets a cookie only" },
        "app/admin/products/[product]/members.csv/route.ts#GET": { none: "reads" },
        // Issue 149: the weeks screen's actions write rows the audit trigger records, and record no event.
        "app/admin/products/[product]/weeks/actions.ts#closeWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
        "app/admin/products/[product]/weeks/actions.ts#reopenWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
        "app/admin/products/[product]/weeks/actions.ts#saveWeekNote": { none: "writes pickup_weeks and week_credits; audited by trigger" },
        "app/admin/products/[product]/weeks/actions.ts#moveWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
        // Issue 137: a member's Skip and Unskip write a ledger row the audit trigger records, and record no event.
        "app/account/weeks/actions.ts#skipWeek": { none: "writes ledger; audited by trigger" },
        "app/account/weeks/actions.ts#unskipWeek": { none: "writes ledger; audited by trigger" },
        // Issue 138: a member's switch writes subscription_options and the weekly price, which the trigger records.
        "app/account/weeks/actions.ts#switchMeal": { none: "writes subscription_options and subscriptions; audited by trigger" },
        // Issue 139: the member's cancel and the admin's write the subscription's status, which the trigger records.
        "app/account/cancel/actions.ts#cancelSubscription": { none: "writes subscriptions; audited by trigger" },
        "app/admin/products/[product]/members/[subscription]/actions.ts#cancelForMember": { none: "writes subscriptions; audited by trigger" },
        // Issue 315: an admin's employee mark writes the member, which the trigger records.
        "app/admin/members/actions.ts#setEmployeeMark": { none: "writes members; audited by trigger" },
        // Issue 145: a member's card save records a refused card or a declined retry, and a charge with no answer.
        "app/account/card/actions.ts#saveCard": { records: ["card_declined", "charge_outcome_unknown", "card_not_saved"] },
        // Issue 156: Your details. A save and a resend count in sign-in's request limit; a confirm records the change;
        // Keep the old email records nothing (its reason is the entry's own). Issue 219 moved them to app/account/details-actions.ts.
        "app/account/details-actions.ts#saveDetails": { records: ["rate_limit_refusal"] },
        "app/account/details-actions.ts#confirmEmailChange": { records: ["email_changed"] },
        "app/account/details-actions.ts#resendEmailChange": { records: ["rate_limit_refusal"] },
        "app/account/details-actions.ts#keepOldEmail": AUDIT_ENTRY_POINTS["app/account/details-actions.ts#keepOldEmail"] ?? { none: "an entry for keepOldEmail" },
        // Issue 140: the menu library's actions and a week's menu write rows the audit trigger records, and record no event.
        "app/admin/products/[product]/menus/actions.ts#createMenu": { none: "writes menus and menu_texts; audited by trigger" },
        "app/admin/products/[product]/menus/actions.ts#saveMenu": { none: "writes menus and menu_texts; audited by trigger" },
        "app/admin/products/[product]/weeks/actions.ts#assignMenu": { none: "writes week_menus; audited by trigger" },
        // Issue 135: the cron route fires the charge run, which records a decline and an outcome it cannot know.
        "app/api/charge-run/route.ts#GET": { records: ["card_declined", "charge_outcome_unknown", "card_not_saved", "charge_unknown_told"] },
        // Issue 142: the weekly lists' two downloads read the week's meals and skips, and record no event.
        "app/admin/products/[product]/lists/pick-list.csv/route.ts#GET": { none: "reads" },
        "app/admin/products/[product]/lists/skips.csv/route.ts#GET": { none: "reads" },
        // Issue 141: the menu run's cron route records the missing-menu reminder; the off link and the menu emails page's
        // two buttons write the member's preference, which the trigger records (their reasons are the entries' own).
        // Issue 231: and the missing-note reminder.
        "app/api/menu-run/route.ts#GET": { records: ["menu_reminder_sent", "note_reminder_sent"] },
        "app/menu-emails/off/route.ts#GET": { none: expect.stringMatching(/\S/) },
        "app/menu-emails/actions.ts#turnMenuEmailsOn": { none: expect.stringMatching(/\S/) },
        "app/menu-emails/actions.ts#turnMenuEmailsOff": { none: expect.stringMatching(/\S/) },
        // Issue 285: the CSA continue route sets a cookie, as the Supper Club's does, and records no event.
        "app/csa/continue/route.ts#GET": { none: "sets a cookie only" },
        // Issue 286: Pay on /csa runs the shared signup, whose events joinSupperClub claims and src/signup.test.ts tests.
        "app/csa/actions.ts#buyShare": {
          none: "records no event of its own: the shared signup writes the same events as joinSupperClub, claimed there and tested in src/signup.test.ts",
        },
      }),
    );
  });
});

describe("issue 56 — the pay action is declared", () => {
  const records = (key: string) => {
    const entry = AUDIT_ENTRY_POINTS[key];
    return entry && "records" in entry ? [...entry.records].sort() : entry;
  };

  it("AC5, AC10 (issue 57): joinSupperClub records the seven signup events", () => {
    expect(records("app/supper-club/actions.ts#joinSupperClub")).toEqual([
      "already_subscribed",
      "card_declined",
      "card_not_saved",
      "charge_outcome_unknown",
      "sold_out",
      "square_customer_duplicates",
      "square_customer_linked",
    ]);
  });

  it("AC10 (issue 57): sold_out is claimed by joinSupperClub alone: \"Try again\" never meets the cap", () => {
    const claiming = Object.entries(AUDIT_ENTRY_POINTS).filter(([key, entry]) => key !== "app/supper-club/actions.ts#joinSupperClub" && "records" in entry && (entry.records as string[]).includes("sold_out"));
    expect(claiming).toEqual([]);
  });
});

describe("issue 55 — the Create Account actions and the Supper Club route are declared", () => {
  const records = (key: string) => {
    const entry = AUDIT_ENTRY_POINTS[key];
    return entry && "records" in entry ? [...entry.records].sort() : entry;
  };

  it("AC4: requestAccountCode records rate_limit_refusal", () => {
    expect(records("app/create-account/actions.ts#requestAccountCode")).toEqual(["rate_limit_refusal"]);
  });

  it("AC8: verifyAccountCode records sign_in_by_code and lock", () => {
    expect(records("app/create-account/actions.ts#verifyAccountCode")).toEqual(["lock", "sign_in_by_code"]);
  });

  it("AC16: resendAccountCode records rate_limit_refusal", () => {
    expect(records("app/create-account/actions.ts#resendAccountCode")).toEqual(["rate_limit_refusal"]);
  });

  it('AC2: the continue route\'s GET is declared as { none: "sets a cookie only" }', () => {
    expect(AUDIT_ENTRY_POINTS["app/supper-club/continue/route.ts#GET"]).toEqual({ none: "sets a cookie only" });
  });
});

// Issue 187, AC3: the language switch's action is gone with the switch, and so is its entry.
describe("AC3 (issue 187) — the action that set the lang cookie no longer exists", () => {
  it("AC3: app/language-actions.ts is not on disk", () => {
    expect(existsSync(fileURLToPath(new URL("./language-actions.ts", import.meta.url)))).toBe(false);
  });

  it("AC3: no AUDIT_ENTRY_POINTS key names setLanguage", () => {
    expect(Object.keys(AUDIT_ENTRY_POINTS).filter((key) => key.includes("setLanguage"))).toEqual([]);
  });
});
