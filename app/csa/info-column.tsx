// The left column of /csa (issue 285): the farm's words and two photos. Built from the same components as the Supper Club's
// (`JoinPage` in app/supper-club/join-page.tsx) with other content. Called inline, `CsaInfo({ ... })`, as `JoinPage` calls
// its own, so `findAll` reaches what it draws.
import type { ReactElement } from "react";
import type { Language, MessageKey, Translator } from "@core/i18n.js";
import { monthDay, weekdayName } from "@core/pickup-week.js";
import type { seasonPickupDays } from "@core/season.js";
import { BulletList } from "../../components/ui/bullet-list";
import { Card } from "../../components/ui/card";
import { Eyebrow } from "../../components/ui/eyebrow";
import { Heading } from "../../components/ui/heading";
import { Hint } from "../../components/ui/hint";
import { Panel } from "../../components/ui/panel";
import { Photo } from "../../components/ui/photo";
import harvestPhoto from "../../public/photos/csa-harvest.avif";
import sharesPhoto from "../../public/photos/csa-shares.avif";

const IN_SHARE = ["csa.item.greens", "csa.item.roots", "csa.item.herbs", "csa.item.other"] as const satisfies readonly MessageKey[];
const SIZES = ["csa.size.full", "csa.size.half"] as const satisfies readonly MessageKey[];

/** The season's first pickup day or days, as a bold lead: one weekday when the first week has one pickup day, else first to last. */
function pickupLead(t: Translator, language: Language, days: { first: string; firstWeekLast: string }): string {
  return days.first === days.firstWeekLast
    ? t("csa.pickupWhenOneDay", { day: weekdayName(days.first, language) })
    : t("csa.pickupWhenDays", { first: weekdayName(days.first, language), last: weekdayName(days.firstWeekLast, language) });
}

export function CsaInfo({ t, language, days }: { t: Translator; language: Language; days: ReturnType<typeof seasonPickupDays> }): ReactElement {
  return (
    <>
      <div className="flex flex-col gap-2">
        <Eyebrow tone="muted">{t("csa.eyebrow")}</Eyebrow>
        <Heading>{t("csa.title")}</Heading>
      </div>
      <Photo file={harvestPhoto} alt={t("csa.photo.harvestAlt")} />
      <p>{t("csa.intro")}</p>
      <p className="text-ink-muted">{t("csa.resource")}</p>
      <Card width="fill">
        <p className="font-display text-section text-teal">{t("csa.inShare")}</p>
        <BulletList items={IN_SHARE.map((key) => t(key))} />
        <Hint>{t("csa.inShareHint")}</Hint>
      </Card>
      <Panel title={t("csa.sizesTitle")}>
        <Photo file={sharesPhoto} alt={t("csa.photo.sharesAlt")} />
        <BulletList items={SIZES.map((key) => t(key))} />
      </Panel>
      {days && (
        <p>
          <strong className="font-semibold">{pickupLead(t, language, days)}</strong>{" "}
          {t("csa.pickupWhere", { first: monthDay(days.first, language), last: monthDay(days.last, language), year: days.last.slice(0, 4) })}
        </p>
      )}
      <p className="text-ink-muted">{t("csa.donated")}</p>
    </>
  );
}
