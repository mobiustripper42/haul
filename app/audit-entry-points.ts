import type { AuditEntryPoints } from "@core/audit-entry-points-check.js";

/**
 * Every server action and route handler, keyed `path#export`, with the audit events it records or the
 * reason it records none, one of `NoneReason` (DEC-071). `npm run verify` fails on an undeclared entry, a stale one, a kind
 * no entry claims, a claimed kind its sibling test never names, a cron path whose route does not record its firing and a
 * CSV route that records no export. A kind recorded at a port, not by an entry, is in `PORT_KINDS` and needs no entry to
 * claim it: `email_sent`, written by `recordingEmail` for every send (issue 341, DEC-072).
 */
export const AUDIT_ENTRY_POINTS: AuditEntryPoints = {
  "app/sign-in/actions.ts#requestCode": { records: ["rate_limit_refusal"] },
  "app/sign-in/actions.ts#verifyCode": { records: ["sign_in_by_code", "lock"] },
  "app/sign-in/actions.ts#signInWithLink": { records: ["sign_in_by_link"] },
  "app/sign-in/actions.ts#signOut": { none: "session only" },
  "app/create-account/actions.ts#requestAccountCode": { records: ["rate_limit_refusal"] },
  "app/create-account/actions.ts#verifyAccountCode": { records: ["sign_in_by_code", "lock"] },
  "app/create-account/actions.ts#resendAccountCode": { records: ["rate_limit_refusal"] },
  "app/supper-club/actions.ts#requestPaneCode": { records: ["rate_limit_refusal"] },
  "app/supper-club/actions.ts#verifyPaneCode": { records: ["sign_in_by_code", "lock"] },
  "app/supper-club/actions.ts#requestPaneAccountCode": { records: ["rate_limit_refusal"] },
  "app/supper-club/actions.ts#verifyPaneAccountCode": { records: ["sign_in_by_code", "lock"] },
  "app/supper-club/actions.ts#resendPaneAccountCode": { records: ["rate_limit_refusal"] },
  "app/supper-club/actions.ts#joinSupperClub": {
    records: ["already_subscribed", "square_customer_linked", "square_customer_duplicates", "card_declined", "card_not_saved", "charge_outcome_unknown", "sold_out"],
  },
  "app/supper-club/continue/route.ts#GET": { none: "session only" },
  "app/csa/continue/route.ts#GET": { none: "session only" },
  // The shared signup writes the same events as joinSupperClub, claimed there and tested in src/signup.test.ts; buyShare
  // records none of its own, and its subscription and ledger writes are audited by trigger.
  "app/csa/actions.ts#buyShare": { none: "audited by trigger" },
  "app/api/charge-run/route.ts#GET": { records: ["card_declined", "card_not_saved", "charge_outcome_unknown", "charge_unknown_told", "charge_run"] },
  "app/api/menu-run/route.ts#GET": { records: ["menu_reminder_sent", "note_reminder_sent", "menu_run"] },
  "app/api/up/route.ts#GET": { none: "reads only" },
  "app/menu-emails/off/route.ts#GET": { none: "audited by trigger" },
  "app/menu-emails/actions.ts#turnMenuEmailsOn": { none: "audited by trigger" },
  "app/menu-emails/actions.ts#turnMenuEmailsOff": { none: "audited by trigger" },
  "app/dev/outbox/route.ts#GET": { none: "dev only" },
  "app/admin/products/[product]/members.csv/route.ts#GET": { records: ["export"] },
  "app/admin/products/[product]/lists/pick-list.csv/route.ts#GET": { records: ["export"] },
  "app/admin/products/[product]/lists/skips.csv/route.ts#GET": { records: ["export"] },
  "app/account/weeks/actions.ts#skipWeek": { none: "audited by trigger" },
  "app/account/weeks/actions.ts#unskipWeek": { none: "audited by trigger" },
  "app/account/weeks/actions.ts#switchMeal": { none: "audited by trigger" },
  "app/account/cancel/actions.ts#cancelSubscription": { none: "audited by trigger" },
  "app/account/card/actions.ts#saveCard": { records: ["card_declined", "charge_outcome_unknown", "card_not_saved"] },
  "app/admin/products/[product]/members/[subscription]/actions.ts#cancelForMember": { none: "audited by trigger" },
  "app/admin/members/actions.ts#setEmployeeMark": { none: "audited by trigger" },
  "app/account/details-actions.ts#saveDetails": { records: ["rate_limit_refusal"] },
  "app/account/details-actions.ts#confirmEmailChange": { records: ["email_changed"] },
  "app/account/details-actions.ts#resendEmailChange": { records: ["rate_limit_refusal"] },
  "app/account/details-actions.ts#keepOldEmail": { none: "exempt table" },
  "app/admin/products/[product]/weeks/actions.ts#closeWeek": { none: "audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#reopenWeek": { none: "audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#saveWeekNote": { none: "audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#moveWeek": { none: "audited by trigger" },
  "app/admin/products/[product]/menus/actions.ts#createMenu": { none: "audited by trigger" },
  "app/admin/products/[product]/menus/actions.ts#saveMenu": { none: "audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#assignMenu": { none: "audited by trigger" },
};
