import type { ReactElement, ReactNode } from "react";
import type { Language, Translator } from "@core/i18n.js";
import { mealLabel } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { monthDay, sharePickupLines } from "@core/pickup-week.js";
import { Badge } from "../../components/ui/badge";
import { Card } from "../../components/ui/card";
import { Hint } from "../../components/ui/hint";
import { SizeRow } from "../../components/ui/size-row";
import type { WeekListRow } from "../../components/ui/week-list";
import type { Share } from "../csa/season";
import { ProductEyebrow } from "./product-line";
import { MARKER_BADGES } from "./week-markers";

/** The share's one History row, its first pickup week's paid ledger row (DEC-064), from the day it was paid. */
export function shareHistoryRow({ season, confirmation }: Share, t: Translator, language: Language): WeekListRow {
  const badge = MARKER_BADGES.paid;
  return {
    id: `share-${confirmation.pickupDate}`,
    title: season.name,
    lines: [mealLabel(confirmation.options), t("account.history.sharePaid", { date: monthDay(confirmation.chargedDate, language) })],
    amount: formatUsdWhole(confirmation.firstChargeCents),
    badge: <Badge kind={badge.kind}>{t(badge.key)}</Badge>,
  };
}

/** Issue 290: the Upcoming card's share Hint: `lead`, a space, then the share's first pickup line. A share-only member's and a both-holder's. */
export function ShareHint({ lead, share, t, language }: { lead: ReactNode; share: Share; t: Translator; language: Language }): ReactElement {
  return (
    <Hint>
      {lead} {sharePickupLines(t, share.confirmation, share.days.last, language).firstPickup}
    </Hint>
  );
}

/** Issue 288: the share card on Your account. Nothing in it is pressed: a share can't be cancelled or refunded here. */
export function ShareCard({ t, language, share }: { t: Translator; language: Language; share: Share }): ReactElement {
  const { season, confirmation, days } = share;
  const lines = sharePickupLines(t, confirmation, days.last, language);
  const badge = MARKER_BADGES.paid;
  return (
    <Card width="fill">
      <ProductEyebrow name={season.name} />
      {SizeRow({ label: mealLabel(confirmation.options), kind: badge.kind, children: t(badge.key) })}
      <p>{lines.firstPickup}</p>
      <p className="text-ink-muted">{lines.where}</p>
      <p className="text-ink-muted">
        {t("account.share.season", {
          first: monthDay(days.first, language),
          last: monthDay(days.last, language),
          year: days.last.slice(0, 4),
          paid: monthDay(confirmation.chargedDate, language),
        })}
      </p>
      <Hint>{t("account.share.noRefund")}</Hint>
    </Card>
  );
}
