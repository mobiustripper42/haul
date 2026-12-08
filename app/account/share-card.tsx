import type { ReactElement } from "react";
import type { Language, Translator } from "@core/i18n.js";
import { mealLabel } from "@core/member-list.js";
import { monthDay, sharePickupLines } from "@core/pickup-week.js";
import type { SignupConfirmation } from "@core/ports/repository.js";
import type { ProductWithOptions } from "@core/products.js";
import { seasonPickupDays } from "@core/season.js";
import { Card } from "../../components/ui/card";
import { Eyebrow } from "../../components/ui/eyebrow";
import { Hint } from "../../components/ui/hint";
import { SizeRow } from "../../components/ui/size-row";
import { findSeason } from "../csa/season";
import { getRepository } from "../services";
import { MARKER_BADGES } from "./week-markers";

/** Issue 288: the member's paid share in the current season, and the season's first and last pickup days; null when any is missing. */
export async function loadShare(
  memberId: string,
): Promise<{ season: ProductWithOptions; confirmation: SignupConfirmation; days: { first: string; last: string } } | null> {
  const season = await findSeason();
  if (!season) return null;
  const confirmation = await getRepository().findSignupConfirmation(memberId, season.id);
  const days = seasonPickupDays(season);
  if (!confirmation || !days) return null;
  return { season, confirmation, days };
}

/** Issue 288: the share card on Your account. Nothing in it is pressed: a share can't be cancelled or refunded here. */
export function ShareCard({ t, language, share }: { t: Translator; language: Language; share: NonNullable<Awaited<ReturnType<typeof loadShare>>> }): ReactElement {
  const { season, confirmation, days } = share;
  const lines = sharePickupLines(t, confirmation, days.last, language);
  const badge = MARKER_BADGES.paid;
  return (
    <Card width="fill">
      <Eyebrow tone="muted">{season.name.toUpperCase()}</Eyebrow>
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
