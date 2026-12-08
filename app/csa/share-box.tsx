import type { Language, Translator } from "@core/i18n.js";
import { formatUsdWhole } from "@core/money.js";
import { sharePickupLines } from "@core/pickup-week.js";
import type { SignupConfirmation } from "@core/ports/repository.js";
import { DetailList } from "../../components/ui/detail-list";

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
  const lines = sharePickupLines(t, confirmation, lastDay, language);
  return (
    <>
      <section className="pane-box">
        <p className="font-display text-section text-teal">{t("csa.done.boxTitle")}</p>
        <DetailList
          columns="two"
          items={[
            ...confirmation.options.map((option) => ({ label: option.typeName, value: option.optionName })),
            { label: t("supperClub.box.paidToday"), value: t("csa.done.paid", { price: formatUsdWhole(confirmation.firstChargeCents) }) },
          ]}
        />
        <div className="flex flex-col gap-1 border-t border-divider pt-5">
          <p className="font-semibold">{lines.firstPickup}</p>
          <p>{lines.where}</p>
        </div>
      </section>
      <section className="pane-next">
        <p className="font-display text-section text-teal">{t("supperClub.next.title")}</p>
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>{t("csa.done.next.paid")}</li>
          <li>{lines.season}</li>
          <li>{t("csa.donated")}</li>
        </ol>
      </section>
    </>
  );
}
