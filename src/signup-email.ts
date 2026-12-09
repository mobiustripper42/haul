import { legalFooter, withSignOff } from "./email-templates.js";
import { createTranslator, type Translator } from "./i18n.js";
import type { Member } from "./members.js";
import { formatUsdWhole } from "./money.js";
import { firstPickupLine, formatPickupDate, pickupWhereLine, sharePickupLines } from "./pickup-week.js";
import type { EmailPort, EmailReceipt } from "./ports/email.js";
import type { SignupConfirmation } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";
import { seasonPickupDays } from "./season.js";

/** What ends both confirmation emails: the sign-off, the address, why the member is getting it, and the legal footer. */
function withEmailEnding(t: Translator, blocks: string[], footerReason: string, siteUrl: string): string {
  const footer = [t("brand.address"), footerReason].join("\n");
  return `${withSignOff(t, blocks.join("\n\n"))}\n${footer}\n\n${legalFooter(t, siteUrl)}`;
}

/**
 * Issue 287: the confirmation email for a paid share, in the member's language, which doubles as its receipt. It reads the
 * pickup lines from `sharePickupLines`, as `/csa/done` does, so the two can't disagree, and names the season's last pickup day,
 * so it rejects when the season has none. It names no weekly charge and no weekly menu: the share is paid for the season.
 */
export async function deliverShareConfirmation(
  email: EmailPort,
  member: Member,
  confirmation: SignupConfirmation,
  season: ProductWithOptions,
  accountUrl: string,
  siteUrl: string,
): Promise<EmailReceipt> {
  const days = seasonPickupDays(season);
  if (!days) throw new Error("The season has no pickup days");
  const t = createTranslator(member.language);
  const lines = sharePickupLines(t, confirmation, days.last, member.language);
  const subject = t("email.shareConfirmation.subject");
  const heading = member.firstName === null ? t("csa.done.title") : t("email.shareConfirmation.heading", { firstName: member.firstName });

  const blocks = [
    heading,
    t("email.shareConfirmation.thanks"),
    [
      ...confirmation.options.map((option) => `${option.typeName}: ${option.optionName}`),
      t("email.shareConfirmation.charged", {
        date: formatPickupDate(confirmation.chargedDate, member.language),
        amount: formatUsdWhole(confirmation.firstChargeCents),
      }),
      lines.firstPickup,
    ].join("\n"),
    [t("email.signupConfirmation.pickup"), lines.where, lines.season, t("csa.donated")].join("\n"),
    t("csa.done.next.paid"),
    `${t("supperClub.done.account")}: ${accountUrl}`,
    t("email.signupConfirmation.signIn"),
    t("email.signupConfirmation.questions"),
  ];
  const text = withEmailEnding(t, blocks, t("email.shareConfirmation.footerReason"), siteUrl);
  return email.send({ to: member.email, memberId: member.id, template: "shareConfirmation", subject, text });
}

/**
 * The confirmation email, in the member's language, through the email port. It builds its own text:
 * the option rows vary in number, and the done page's strings are reused so the two can't disagree.
 * `accountUrl` is the whole link, since the core can't know the app's paths; `siteUrl` is the site's
 * address, for the legal footer's links.
 */
export function deliverSignupConfirmation(
  email: EmailPort,
  member: Member,
  confirmation: SignupConfirmation,
  accountUrl: string,
  siteUrl: string,
): Promise<EmailReceipt> {
  const t = createTranslator(member.language);
  const weekly = formatUsdWhole(confirmation.weeklyCents);
  const week = { weekOf: confirmation.pickupDate, firstDay: confirmation.firstDay, lastDay: confirmation.lastDay, moved: confirmation.moved };
  const subject = t("email.signupConfirmation.subject");
  const heading =
    member.firstName === null ? t("supperClub.done.title") : t("email.signupConfirmation.heading", { firstName: member.firstName });

  const blocks = [
    heading,
    t("email.signupConfirmation.thanks"),
    [
      ...confirmation.options.map((option) => `${option.typeName}: ${option.optionName}`),
      t("email.signupConfirmation.charged", {
        date: formatPickupDate(confirmation.chargedDate, member.language),
        amount: formatUsdWhole(confirmation.firstChargeCents),
      }),
      `${t("supperClub.weeklyLabel")}: ${weekly}`,
      firstPickupLine(t, week, member.language),
    ].join("\n"),
    `${t("email.signupConfirmation.pickup")}\n${pickupWhereLine(t, week, member.language)}`,
    `${t("email.signupConfirmation.eachWeek")}\n${[
      t("supperClub.next.menu"),
      t("supperClub.next.charge", { price: weekly }),
      t("supperClub.next.change"),
    ].join(" ")}`,
    `${t("supperClub.done.account")}: ${accountUrl}`,
    t("email.signupConfirmation.signIn"),
    t("email.signupConfirmation.questions"),
  ];
  const text = withEmailEnding(t, blocks, t("email.signupConfirmation.footerReason"), siteUrl);
  return email.send({ to: member.email, memberId: member.id, template: "signupConfirmation", subject, text });
}
