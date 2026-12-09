import { adminMemberPath } from "./admin-paths.js";
import { renderEmail, siteLink, type EmailTemplateName } from "./email-templates.js";
import { employeeDiscountPercent, memberSignupConfirmation } from "./employee-discount.js";
import { createTranslator, pluralKey, type Language, type Translator } from "./i18n.js";
import {
  chargeLine,
  logStepFailure,
  recordDecline,
  recordOutcomeUnknown,
  renderReceipt,
  RESEND_AFTER_MS,
  sendCharge,
  sendMemberEmail as sendEmailTo,
  settlePaid,
  weekNamed,
} from "./ledger-charge.js";
import { formatUsd, formatUsdWhole } from "./money.js";
import { clevelandDate, cutoffInstant, latestCutoffWeek, pickupOver } from "./pickup-week.js";
import { memberDisplayName, type Member } from "./members.js";
import type { EmailPort } from "./ports/email.js";
import { PaymentsError, type PaymentsPort } from "./ports/payments.js";
import type { Actor, AuditEventDetail, PendingCharge, Repository } from "./ports/repository.js";
import { isPrepaid, requireSupperClub, type ProductWithOptions } from "./products.js";
import { recordEventAs } from "./record-event.js";
import { deliverShareConfirmation, deliverSignupConfirmation } from "./signup-email.js";

/**
 * The charge run (issue 134; DEC-003, DEC-004, DEC-034, DEC-035). Each firing writes a ledger row for every subscription
 * due the latest week whose cutoff has passed: `pending` to charge, or (issue 150) `paid` at 0 cents where a week credit
 * paid the week, which its member is emailed, or its picks sum to 0 cents. It then settles every `pending` row it can: a charge on the card on file, or,
 * where a charge must not be sent, a lookup of what Square already took; for an active subscription with no card on file, a
 * `NO_CARD` decline through the decline path and email (issue 254; DEC-053). The ledger is the queue, so a firing over the
 * same state writes no second row, charges with the same key and emails once. Every write runs under
 * `CHARGE_RUN_ACTOR`, and the provider calls run between `withActor` commits, never inside one. One row's failure never
 * stops the rest.
 */

/** `now` is the firing's start; `clock` is read for the moment an answer came back, which `paid_at` records. */
export type ChargeRunDeps = {
  repo: Repository;
  payments: PaymentsPort;
  email: EmailPort;
  now: Date;
  clock: () => Date;
  siteUrl: string;
  accountUrl: string;
  /** Where the decline email sends the member to update their card. */
  cardUrl: string;
};

/**
 * `weekOf` is the week enrolled, null when no week's cutoff has passed; `enrolled` the rows written; `paid` the rows this
 * run's confirm answered `confirmed`, by charge or by lookup; `declined` the rows it declined; `unknown` the
 * `charge_outcome_unknown` events it recorded; `dropped` the closed weeks' rows it deleted; `skipped` that the firing found
 * another's lease held and did nothing; `locked` (issue 196) the rows it wrote `locked`, a subset of `enrolled`.
 */
export type ChargeRunReport = {
  weekOf: string | null;
  enrolled: number;
  paid: number;
  declined: number;
  unknown: number;
  dropped: number;
  skipped: boolean;
  locked: number;
  /** Issue 296: the admin emails this firing sent about rows it could not confirm. */
  told: number;
};

export const CHARGE_RUN_ACTOR: Actor = { system: "charge-run" };

/** How long a firing's lease lasts from its claim (issue 174; DEC-038): past it, a firing that never released is presumed dead. */
export const CHARGE_RUN_LEASE_MS = 30 * 60_000;
/** The name the charge run's lease is held under. */
export const CHARGE_RUN_LEASE = "charge-run";

/** The report with every count 0: the run's starting point, and what a skipped firing returns. */
function zeroReport(weekOf: string | null, skipped: boolean): ChargeRunReport {
  return { weekOf, enrolled: 0, paid: 0, declined: 0, unknown: 0, dropped: 0, skipped, locked: 0, told: 0 };
}

/** Issue 296: a row the firing recorded unknown, with what Square took when it took another amount. */
type UnknownRow = { product: ProductWithOptions; row: PendingCharge; chargedCents?: number };

/**
 * Turns the ledger into charges for the latest week whose cutoff has passed, and settles every `pending` row. One firing
 * at a time (issue 174; DEC-038): it claims the run's lease before anything else, and a firing that finds it held does
 * nothing and reports `skipped`. The lease is released once the body ends, however it ends.
 */
export async function runCharges(deps: ChargeRunDeps): Promise<ChargeRunReport> {
  const { repo, clock } = deps;
  const at = clock();
  const token = await repo.claimRunLease(CHARGE_RUN_LEASE, at, new Date(at.getTime() + CHARGE_RUN_LEASE_MS));
  if (token === null) return zeroReport(null, true);
  try {
    return await chargeRunBody(deps);
  } finally {
    await repo.releaseRunLease(CHARGE_RUN_LEASE, token);
  }
}

async function chargeRunBody(deps: ChargeRunDeps): Promise<ChargeRunReport> {
  const { repo, now } = deps;
  const product = await requireSupperClub(repo);
  const weekOf = latestCutoffWeek(product, now);
  const report = zeroReport(weekOf, false);
  const unknownRows: UnknownRow[] = [];
  if (weekOf !== null) {
    // Issue 316: read once per firing; every enrol of the firing takes the same percent.
    const employeePercent = await employeeDiscountPercent(repo);
    const enrolled = await repo.withActor(CHARGE_RUN_ACTOR, (scoped) => scoped.enrolWeek(product.id, weekOf, cutoffInstant(product, weekOf), employeePercent));
    report.enrolled = enrolled.pending + enrolled.zeroCents + enrolled.byWeekCredit.length + enrolled.locked.length;
    report.locked = enrolled.locked.length;
    // After the commit, as the receipt is: a row paid by a week credit is paid, and its member is told so.
    for (const row of enrolled.byWeekCredit) await sendWeekCreditReceipt(deps, product, weekOf, row.memberId);
    // Issue 196: a locked week is told the same way: its member's card is still declined and no meal is coming.
    for (const row of enrolled.locked) await sendLockedNotice(deps, product, weekOf, row.memberId);
  }
  // Issue 282 (DEC-064): a lost charge is resolved for every product, though only the Supper Club's weeks are enrolled.
  for (const each of await repo.listProducts()) {
    // One product's failed read must not stop the products after it.
    let rows: PendingCharge[];
    try {
      rows = await repo.listPendingCharges(each.id);
    } catch (error) {
      logFailure("list", error);
      continue;
    }
    for (const row of rows) {
      try {
        await settle(deps, each, row, report, unknownRows);
      } catch (error) {
        logFailure("row", error);
      }
    }
  }
  await tellAdmins(deps, unknownRows, report);
  return report;
}

/**
 * Issue 296: each admin's one email listing the firing's rows no admin has been told about yet, in the order the run
 * recorded them. A row counts as told once any admin's send succeeded, which a `charge_unknown_told` event per admin per
 * row records; a row every send failed for is tried again by the next firing. A failed step is logged and stops nothing.
 */
async function tellAdmins(deps: ChargeRunDeps, rows: UnknownRow[], report: ChargeRunReport): Promise<void> {
  if (rows.length === 0) return;
  const { repo, email, siteUrl } = deps;
  let untold: UnknownRow[];
  let admins: Member[];
  try {
    untold = [];
    const seen = new Set<string>();
    for (const each of rows) {
      // A row recorded twice in one firing is one line, the first recorded, which keeps what Square took.
      if (seen.has(each.row.ledgerId)) continue;
      seen.add(each.row.ledgerId);
      if (!(await repo.hasEventForLedger("charge_unknown_told", each.row.ledgerId))) untold.push(each);
    }
    if (untold.length === 0) return;
    admins = await repo.listAdmins();
  } catch (error) {
    logFailure("tell", error);
    return;
  }
  for (const admin of admins) {
    try {
      const t = createTranslator(admin.language);
      const lines: string[] = [];
      const sent: UnknownRow[] = [];
      for (const each of untold) {
        // A row whose line can't be built is left out of this email, not the others with it.
        try {
          lines.push(await unknownLine(deps, t, admin.language, each));
          sent.push(each);
        } catch (error) {
          logFailure("unknown line", error);
        }
      }
      if (sent.length === 0) continue;
      const count = t(pluralKey(admin.language, "email.chargeUnknown.count", sent.length), { n: sent.length });
      const message = renderEmail("chargeUnknown", admin.language, { count, rows: lines.join("\n") }, siteUrl);
      await email.send({ to: admin.email, memberId: admin.id, template: "chargeUnknown", subject: message.subject, text: message.text });
      report.told++;
      for (const each of sent) {
        await recordEventAs(repo, CHARGE_RUN_ACTOR, { kind: "charge_unknown_told", memberId: admin.id, detail: { ledgerId: each.row.ledgerId } });
      }
    } catch (error) {
      logFailure("admin email", error);
    }
  }
}

/** One row's line in the admins' email: its member, product, the week when the product names one, the amount and the admin's page for the subscription. */
async function unknownLine(deps: ChargeRunDeps, t: Translator, language: Language, { product, row, chargedCents }: UnknownRow): Promise<string> {
  const found = await deps.repo.findMemberById(row.memberId);
  if (!found) throw new Error("the member of an unknown row is gone");
  const name = memberDisplayName(found);
  const member = name === null ? found.email : t("email.chargeUnknown.member", { name, email: found.email });
  const owed = formatUsd(row.amountCents);
  const amount = chargedCents === undefined ? owed : t("email.chargeUnknown.amountTaken", { amount: owed, taken: formatUsd(chargedCents) });
  const link = siteLink(deps.siteUrl, adminMemberPath(product.id, row.subscriptionId));
  if (isPrepaid(product)) return t("email.chargeUnknown.rowShare", { member, product: product.name, amount, link });
  const week = await weekNamed(deps.repo, product, row.pickupDate, language);
  return t("email.chargeUnknown.row", { member, product: product.name, week, amount, link });
}

/** The log line for a failure: its name and code, never its message, which can carry the provider's text. */
function logFailure(step: string, error: unknown): void {
  logStepFailure("charge run", step, error);
}

/**
 * One row of `product`'s. A stranded signup (its subscription still `pending`), a closed week's row and a row whose charge is out (a
 * member's charge, which the run never sends) are looked up, never charged; an active subscription's row with
 * no card on file is declined `NO_CARD`; any other is charged on the card on file. What Square took, however found, is
 * confirmed, a found payment of a card the member entered saving its card as the member's own charge would; a decline is recorded; anything else
 * leaves the row `pending` and records that the outcome is unknown.
 */
async function settle(
  deps: ChargeRunDeps,
  product: ProductWithOptions,
  row: PendingCharge,
  report: ChargeRunReport,
  unknownRows: UnknownRow[],
): Promise<void> {
  const { repo, payments, clock } = deps;
  const stranded = row.subscriptionStatus === "pending";
  try {
    let paymentId: string;
    let chargedCents: number;
    if (stranded || row.closed || row.chargeSentAt !== null) {
      const lookupStartedAt = clock();
      const found = await payments.findPaymentByReference({ referenceId: row.ledgerId, since: row.createdAt });
      if (!found) {
        // A closed week's row nobody paid for is deleted once the week's pickup is over: the week is not charged. A row whose
        // charge is out is never dropped: its member's charge may yet turn up as a payment, and the row stays as it is. A
        // cancelled subscription's, sent ten minutes or more before this lookup started and not found, has no member to
        // enter another card: its charge ends, by the stamp this run listed, so a charge taken over meanwhile is left alone.
        if (!stranded && row.chargeSentAt === null && pickupOver({ lastDay: row.lastPickupDay }, clevelandDate(deps.now)) && (await dropRow(repo, row.ledgerId))) report.dropped++;
        const sentAt = row.chargeSentAt;
        if (sentAt !== null && row.subscriptionStatus === "cancelled" && lookupStartedAt.getTime() - sentAt.getTime() >= RESEND_AFTER_MS) {
          await repo.withActor(CHARGE_RUN_ACTOR, (scoped) => scoped.abandonCharge(row.ledgerId, sentAt));
        }
        return;
      }
      ({ paymentId, amountCents: chargedCents } = found);
    } else if (row.cardId === null) {
      // An active subscription whose member has no card on file: nothing to charge, and nothing is sent to Square.
      await declineAndEmail(deps, product, row, "NO_CARD", report);
      return;
    } else {
      const result = await sendCharge(payments, { row, line: chargeLine(product, row), sourceId: row.cardId, customerId: row.customerId, customerInitiated: false });
      if (result.outcome === "declined") {
        await declineAndEmail(deps, product, row, result.code, report);
        return;
      }
      ({ paymentId } = result);
      chargedCents = row.amountCents;
    }
    // The answer is back: this is the moment `paid_at` records.
    const paidAt = clock();
    // A payment made from a card the member entered is theirs: its card is saved from it. A saved card's charge has none to save.
    const confirmed =
      row.chargeSentAt === null
        ? await repo.withActor(CHARGE_RUN_ACTOR, (scoped) => scoped.confirmSignupRows(row.ledgerId, paymentId, chargedCents, paidAt))
        : (
            await settlePaid(repo, payments, CHARGE_RUN_ACTOR, {
              ledgerId: row.ledgerId,
              paymentId,
              amountCents: chargedCents,
              customerId: row.customerId,
              memberId: row.memberId,
              paidAt,
            })
          ).confirmed;
    if (confirmed === "mismatch") {
      // What Square took is not the ledger's amount: nothing turns paid and no member email goes; the admins are told at the end of the firing by `tellAdmins`.
      await recordUnknown(repo, product, row, report, { chargedCents, ledgerCents: row.amountCents }, unknownRows);
      return;
    }
    if (confirmed === "confirmed") {
      report.paid++;
      await sendEmail(deps, product, row, stranded, paidAt);
    }
  } catch (error) {
    logFailure("charge", error);
    await recordUnknown(repo, product, row, report, error instanceof PaymentsError ? { code: error.code } : {}, unknownRows);
  }
}

/**
 * A charge's decline, or a `NO_CARD` one: the row declined and counted, and the `cardDeclined` email sent only by the
 * firing that turned the row declined: a loser of the race has nothing to tell the member.
 */
async function declineAndEmail(deps: ChargeRunDeps, product: ProductWithOptions, row: PendingCharge, code: string, report: ChargeRunReport): Promise<void> {
  const flipped = await recordDecline(deps.repo, CHARGE_RUN_ACTOR, row.memberId, row.ledgerId, code, row.attempt);
  report.declined++;
  if (!flipped) return;
  await sendMemberEmail(deps, row.memberId, async (member) => {
    const week = await weekNamed(deps.repo, product, row.pickupDate, member.language);
    return renderEmail("cardDeclined", member.language, { week, amount: formatUsdWhole(row.amountCents), link: deps.cardUrl }, deps.siteUrl);
  });
}

/** Deletes a closed week's unpaid row; a throw is the caller's to treat as an unknown outcome. */
function dropRow(repo: Repository, ledgerId: string): Promise<boolean> {
  return repo.withActor(CHARGE_RUN_ACTOR, (scoped) => scoped.dropClosedWeekRow(ledgerId));
}

/**
 * Counts the unknown outcome and records it, with the ledger id and whatever the case adds. Issue 296: the row joins the
 * firing's list, which `tellAdmins` sends at the end, with what Square took when it took another amount.
 */
async function recordUnknown(
  repo: Repository,
  product: ProductWithOptions,
  row: PendingCharge,
  report: ChargeRunReport,
  more: AuditEventDetail,
  unknownRows: UnknownRow[],
): Promise<void> {
  report.unknown++;
  unknownRows.push(more.chargedCents === undefined ? { product, row } : { product, row, chargedCents: more.chargedCents });
  await recordOutcomeUnknown(repo, CHARGE_RUN_ACTOR, row.memberId, row.ledgerId, more);
}

/** The run's try-and-log send, under its own log source. */
const sendMemberEmail = (
  deps: ChargeRunDeps,
  memberId: string,
  render: (member: Member) => Promise<{ template: EmailTemplateName; subject: string; text: string } | null>,
): Promise<void> => sendEmailTo(deps, "charge run", memberId, render);

/**
 * The email for a row this run flipped to paid: the signup confirmation for a stranded signup, the member never having
 * had one, and the receipt for any other. Issue 282: a prepaid product's row gets neither, both naming the Supper Club.
 * Issue 287: a prepaid product's stranded row gets the share's confirmation instead; one that is not stranded gets nothing.
 */
function sendEmail(deps: ChargeRunDeps, product: ProductWithOptions, row: PendingCharge, stranded: boolean, paidAt: Date): Promise<void> {
  const { repo, email, siteUrl, accountUrl } = deps;
  const productId = product.id;
  if (isPrepaid(product)) {
    if (!stranded) return Promise.resolve();
    return sendMemberEmail(deps, row.memberId, async (member) => {
      const confirmation = await repo.findSignupConfirmation(row.memberId, productId);
      if (confirmation) await deliverShareConfirmation(email, member, confirmation, product, accountUrl, siteUrl);
      return null;
    });
  }
  return sendMemberEmail(deps, row.memberId, async (member) => {
    if (stranded) {
      const confirmation = await memberSignupConfirmation(repo, member, productId);
      if (confirmation) await deliverSignupConfirmation(email, member, confirmation, accountUrl, siteUrl);
      return null;
    }
    return renderReceipt(repo, product, row, paidAt, member, siteUrl);
  });
}

/** The receipt for a week a week credit paid, to its member: a failed send is logged and undoes nothing, as the receipt's. */
function sendWeekCreditReceipt(deps: ChargeRunDeps, product: ProductWithOptions, pickupDate: string, memberId: string): Promise<void> {
  return sendMemberEmail(deps, memberId, async (member) => {
    const week = await weekNamed(deps.repo, product, pickupDate, member.language);
    return renderEmail("weekCreditReceipt", member.language, { week }, deps.siteUrl);
  });
}

/** Issue 196: the notice for a week locked by a declined card, to its member, linking to Update your card: no meal is coming. A failed send is logged and undoes nothing. */
function sendLockedNotice(deps: ChargeRunDeps, product: ProductWithOptions, pickupDate: string, memberId: string): Promise<void> {
  return sendMemberEmail(deps, memberId, async (member) => {
    const week = await weekNamed(deps.repo, product, pickupDate, member.language);
    return renderEmail("cardLocked", member.language, { week, link: deps.cardUrl }, deps.siteUrl);
  });
}
