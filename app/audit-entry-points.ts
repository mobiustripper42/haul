import type { AuditEntryPoints } from "@core/audit-entry-points-check.js";

/**
 * Every server action and route handler, keyed `path#export`, with the audit events it records or the
 * reason it records none (DEC-028). `npm run verify` fails on an undeclared entry, a stale one, a kind
 * no entry claims and a claimed kind its sibling test never names.
 */
export const AUDIT_ENTRY_POINTS: AuditEntryPoints = {
  "app/sign-in/actions.ts#requestCode": { records: ["rate_limit_refusal"] },
  "app/sign-in/actions.ts#verifyCode": { records: ["sign_in_by_code", "lock"] },
  "app/sign-in/actions.ts#signInWithLink": { records: ["sign_in_by_link"] },
  "app/sign-in/actions.ts#signOut": { none: "ends the session; writes no data" },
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
  "app/supper-club/continue/route.ts#GET": { none: "sets a cookie only" },
  "app/csa/continue/route.ts#GET": { none: "sets a cookie only" },
  "app/csa/actions.ts#buyShare": { none: "records no event of its own: the shared signup writes the same events as joinSupperClub, claimed there and tested in src/signup.test.ts" },
  "app/api/charge-run/route.ts#GET": { records: ["card_declined", "card_not_saved", "charge_outcome_unknown", "charge_unknown_told"] },
  "app/api/menu-run/route.ts#GET": { records: ["menu_reminder_sent", "note_reminder_sent"] },
  "app/menu-emails/off/route.ts#GET": { none: "writes members; audited by trigger" },
  "app/menu-emails/actions.ts#turnMenuEmailsOn": { none: "writes members; audited by trigger" },
  "app/menu-emails/actions.ts#turnMenuEmailsOff": { none: "writes members; audited by trigger" },
  "app/dev/outbox/route.ts#GET": { none: "dev only; reads" },
  "app/admin/products/[product]/members.csv/route.ts#GET": { none: "reads" },
  "app/admin/products/[product]/lists/pick-list.csv/route.ts#GET": { none: "reads" },
  "app/admin/products/[product]/lists/skips.csv/route.ts#GET": { none: "reads" },
  "app/account/weeks/actions.ts#skipWeek": { none: "writes ledger; audited by trigger" },
  "app/account/weeks/actions.ts#unskipWeek": { none: "writes ledger; audited by trigger" },
  "app/account/weeks/actions.ts#switchMeal": { none: "writes subscription_options and subscriptions; audited by trigger" },
  "app/account/cancel/actions.ts#cancelSubscription": { none: "writes subscriptions; audited by trigger" },
  "app/account/card/actions.ts#saveCard": { records: ["card_declined", "charge_outcome_unknown", "card_not_saved"] },
  "app/admin/products/[product]/members/[subscription]/actions.ts#cancelForMember": { none: "writes subscriptions; audited by trigger" },
  "app/admin/members/actions.ts#setEmployeeMark": { none: "writes members; audited by trigger" },
  "app/account/details-actions.ts#saveDetails": { records: ["rate_limit_refusal"] },
  "app/account/details-actions.ts#confirmEmailChange": { records: ["email_changed"] },
  "app/account/details-actions.ts#resendEmailChange": { records: ["rate_limit_refusal"] },
  "app/account/details-actions.ts#keepOldEmail": { none: "writes email_changes, exempt from the audit trigger: it holds a code's hash" },
  "app/admin/products/[product]/weeks/actions.ts#closeWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#reopenWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#saveWeekNote": { none: "writes pickup_weeks and week_credits; audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#moveWeek": { none: "writes pickup_weeks and week_credits; audited by trigger" },
  "app/admin/products/[product]/menus/actions.ts#createMenu": { none: "writes menus and menu_texts; audited by trigger" },
  "app/admin/products/[product]/menus/actions.ts#saveMenu": { none: "writes menus and menu_texts; audited by trigger" },
  "app/admin/products/[product]/weeks/actions.ts#assignMenu": { none: "writes week_menus; audited by trigger" },
};
