import type { Language, Translator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import { firstPickupLine, monthDay, weekdayName } from "@core/pickup-week.js";
import type { SignupConfirmation } from "@core/ports/repository.js";

/**
 * "Your share" and "What happens next", the two parts of the share's confirmation (issue 286): `SignupBox`'s classes and
 * shape with the share's own lines, which name the season's pickup day and no weekly charge. The pickup day is the paid
 * week's own (`confirmation.firstDay`), so a page opened after that week's cutoff still names the week paid for; `lastDay` is
 * the season's last pickup day.
 */
export function ShareBox({
  t,
  language,
  confirmation,
  lastDay,
}: {
  t: Translator;
  language: Language;
  confirmation: SignupConfirmation;
  lastDay: string;
}) {
  const week = { weekOf: confirmation.pickupDate, firstDay: confirmation.firstDay, lastDay: confirmation.lastDay, moved: confirmation.moved };
  const day = weekdayName(confirmation.firstDay, language);
  const label = "text-label text-teal-muted";
  return (
    <>
      <section className="pane-box">
        <p className="font-display text-section text-teal">{t("csa.done.boxTitle")}</p>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4">
          {confirmation.options.map((option) => (
            <div key={option.typeName} className="flex flex-col gap-0.5">
              <dt className={`${label} uppercase`}>{option.typeName}</dt>
              <dd className="font-semibold">{option.optionName}</dd>
            </div>
          ))}
          <div className="flex flex-col gap-0.5">
            <dt className={`${label} uppercase`}>{t("supperClub.box.paidToday")}</dt>
            <dd className="font-semibold">{t("csa.done.paid", { price: formatUsdWhole(confirmation.firstChargeCents) })}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-1 border-t border-divider pt-5">
          <p className="font-semibold">{firstPickupLine(t, week, language)}</p>
          <p>{t("csa.done.pickupWhere", { day })}</p>
        </div>
      </section>
      <section className="pane-next">
        <p className="font-display text-section text-teal">{t("supperClub.next.title")}</p>
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>{t("csa.done.next.paid")}</li>
          <li>{t("csa.done.next.pickup", { day, first: monthDay(confirmation.firstDay, language), last: monthDay(lastDay, language) })}</li>
          <li>{t("csa.donated")}</li>
        </ol>
      </section>
    </>
  );
}
