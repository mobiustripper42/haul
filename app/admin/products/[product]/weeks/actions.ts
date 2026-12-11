"use server";

// The weeks screen's five server actions (docs/SPEC.md §7.2), each bound to the product of the page it is on (issue 291). Each calls
// `requireAdmin` first, then `requireAdminProduct`, works out what the
// weeks say from the clock and the database, and writes under `withActor` so the audit trigger names the admin.
// A form that asks for what the screen never offers (a closed week's move, a note after the cutoff, a reopen after the
// cutoff, a week that is not listed) goes back to the weeks and writes nothing; only a stale form reaches those.
import { redirect } from "next/navigation";
import { noteBlock, renderEmail } from "@core/email-templates.js";
import { createTranslator } from "@core/i18n.js";
import { checkMove, isDate, pickupWeek, weekTitle } from "@core/pickup-week.js";
import { requireAdminProduct } from "../../../admin-product";
import { adminProductPath } from "../../../../paths";
import { OPEN_PANEL } from "./open-panel";
import { getEmail, getRepository, getSiteUrl } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { sendAfterResponse, textField } from "../../../../sign-in/shared";
import { loadCalendar } from "./calendar";

/** A note as saved: trimmed, and no note at all when nothing is left (`note` is `nonblank_text`). */
const noteField = (formData: FormData): string | null => textField(formData, "note") || null;

/** The listed week the form names under the product it is bound to, its stored row, and the repository; null when the form names none. Not found for a product without Weeks (issue 291). */
async function weekOf(productId: string, formData: FormData, now: Date) {
  const repo = getRepository();
  const { product, weeks, changed } = await loadCalendar(repo, now, await requireAdminProduct(productId, "weeks"));
  const key = textField(formData, "week");
  const week = weeks.find((listed) => listed.weekOf === key);
  return week ? { repo, product, week, row: changed.find((changedWeek) => changedWeek.weekOf === key) ?? null } : null;
}

/**
 * Closes the week with the note given, granting a week credit to every subscription charged for it, then emails each
 * subscription due the week (docs/SPEC.md §7.2) after the response, one `after` apiece, so a failed send is logged and
 * never undoes the close. The due list is read in the close's own transaction, and only when this call closed the
 * week: a stale form reaching an already closed week sends nothing. The note, when there is one, is in both emails (issue 231).
 */
export async function closeWeek(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const now = new Date();
  const found = await weekOf(productId, formData, now);
  if (found) {
    const { repo, product, week } = found;
    const note = noteField(formData);
    const due = await repo.withActor({ member: admin.id }, async (scoped) =>
      (await scoped.closePickupWeek(product.id, week.weekOf, note, now)) ? scoped.listWeekDue(product.id, week.weekOf, week.cutoff) : [],
    );
    for (const { member, notice } of due) {
      sendAfterResponse(
        member.id,
        async () => member,
        async () => {
          const siteUrl = getSiteUrl();
          const t = createTranslator(member.language);
          const title = weekTitle(t, pickupWeek(product, week.weekOf, null), member.language);
          const block = noteBlock(note === null ? null : t("email.weekClosed.note", { note }), "below");
          const rendered = renderEmail(
            notice === "weekCredit" ? "weekClosedCredit" : "weekClosedNoCharge",
            member.language,
            { week: title, note: block },
            siteUrl,
          );
          await getEmail().send({ to: member.email, memberId: member.id, ...rendered });
        },
        "week closed email not delivered",
      );
    }
  }
  redirect(adminProductPath(productId, "weeks"));
}

/** Reopens a week closed before its cutoff: its note is cleared and the week credits its closing gave are withdrawn. */
export async function reopenWeek(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const found = await weekOf(productId, formData, new Date());
  if (found?.week.canReopen) {
    const { repo, product, week } = found;
    await repo.withActor({ member: admin.id }, (scoped) => scoped.reopenPickupWeek(product.id, week.weekOf));
  }
  redirect(adminProductPath(productId, "weeks"));
}

/**
 * Saves a listed week's note to members, and nothing else about it, until its cutoff passes. A blank note clears it; a
 * week with no row gets one, which `savePickupWeek` deletes again when it differs from the rule in nothing (DEC-030).
 */
export async function saveWeekNote(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const found = await weekOf(productId, formData, new Date());
  if (found && !found.week.cutoffPassed) {
    const { repo, product, week, row } = found;
    const note = noteField(formData);
    const saved = row ?? { weekOf: week.weekOf, closedAt: null, firstDay: null, lastDay: null };
    await repo.withActor({ member: admin.id }, (scoped) => scoped.savePickupWeek(product.id, { ...saved, note }));
  }
  redirect(adminProductPath(productId, "weeks"));
}

/**
 * Puts a menu on a listed week, before or after its cutoff, or with `menu` empty takes it off (issue 140). A closed week
 * keeps the menu it had and takes no change; a week not listed, or a menu that is not in the library, writes nothing.
 */
export async function assignMenu(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const found = await weekOf(productId, formData, new Date());
  if (found && found.week.closedAt === null) {
    const { repo, product, week } = found;
    const menuId = textField(formData, "menu") || null;
    await repo.withActor({ member: admin.id }, (scoped) => scoped.assignWeekMenu(product.id, week.weekOf, menuId));
  }
  redirect(adminProductPath(productId, "weeks"));
}

/**
 * Moves an open week's pickup days, or with `putBack` returns them to the ordinary ones. The move is checked in
 * full before anything is written (the database checks are a backstop): a fault sends the form back with the dates
 * entered. Days that are the ordinary ones are saved as no move, so a week with nothing else on it has no row.
 */
export async function moveWeek(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const found = await weekOf(productId, formData, new Date());
  const putBack = formData.has("putBack");
  const firstDay = textField(formData, "firstDay");
  const lastDay = textField(formData, "lastDay");
  if (found && found.week.closedAt === null && (putBack || (isDate(firstDay) && isDate(lastDay)))) {
    const { repo, product, week, row } = found;
    if (!putBack) {
      const fault = checkMove(product, week.weekOf, firstDay, lastDay);
      if (fault !== "ok") {
        redirect(`${adminProductPath(productId, "weeks")}?${new URLSearchParams({ move: week.weekOf, error: fault, first: firstDay, last: lastDay })}#${OPEN_PANEL}`);
      }
    }
    const ordinary = pickupWeek(product, week.weekOf, null);
    const ordinaryDays = putBack || (firstDay === ordinary.firstDay && lastDay === ordinary.lastDay);
    await repo.withActor({ member: admin.id }, (scoped) =>
      scoped.savePickupWeek(product.id, {
        weekOf: week.weekOf,
        closedAt: null,
        note: row?.note ?? null,
        firstDay: ordinaryDays ? null : firstDay,
        lastDay: ordinaryDays ? null : lastDay,
      }),
    );
  }
  redirect(adminProductPath(productId, "weeks"));
}
