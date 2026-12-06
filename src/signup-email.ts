import { legalFooter, withSignOff } from "./email-templates.js";
import { createTranslator } from "./i18n.js";
import type { Member } from "./members.js";
import { formatUsdWhole } from "./money.js";
import { firstPickupLine, formatPickupDate, pickupWhereLine } from "./pickup-week.js";
import type { EmailPort, EmailReceipt } from "./ports/email.js";
import type { SignupConfirmation } from "./ports/repository.js";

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
  const week = { weekOf: confirmation.pickupDate, firstDay: confirmation.firstDay, lastDay: confirmation.lastDay };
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
  const footer = [t("brand.address"), t("email.signupConfirmation.footerReason")].join("\n");
  const text = `${withSignOff(t, blocks.join("\n\n"))}\n${footer}\n\n${legalFooter(t, siteUrl)}`;
  return email.send({ to: member.email, memberId: member.id, template: "signupConfirmation", subject, text });
}
