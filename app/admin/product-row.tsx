// Issue 291: a row of the admin's product list, drawn for a current product and for one under Past, and the one home of its
// kind line. It only arranges existing components: the name and Open go to the product's Members.
import type { ReactNode } from "react";
import { adminProductPath } from "@core/admin-paths.js";
import { DEFAULT_LANGUAGE, type Language, type Translator } from "@core/i18n.js";
import { firstWeek, monthDay, pickupWeek, weekdayName } from "@core/pickup-week.js";
import { isPrepaid, type ListedProduct, type ProductWithOptions } from "@core/products.js";
import { seasonPickupDays } from "@core/season.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Hint } from "../../components/ui/hint";
import { ListRow } from "../../components/ui/list-row";
import { TextLink } from "../../components/ui/text-link";

/**
 * The row's kind line: a weekly product's pickup weekdays, or a season's weekdays and its first and last pickup days. The
 * weekdays are its first week's, one when its two pickup days are the same; a season's days are `seasonPickupDays`, as month
 * and day with the year on its own, as app/csa/info-column.tsx writes them.
 */
export function productKindLine(t: Translator, product: ProductWithOptions, language: Language = DEFAULT_LANGUAGE): string {
  const { firstDay, lastDay } = pickupWeek(product, firstWeek(product), null);
  const oneDay = firstDay === lastDay;
  const days = isPrepaid(product) ? seasonPickupDays(product) : null;
  if (days === null) {
    return oneDay
      ? t("admin.products.weeklyOneDay", { day: weekdayName(firstDay, language) })
      : t("admin.products.weekly", { first: weekdayName(firstDay, language), last: weekdayName(lastDay, language) });
  }
  const dates = { first: monthDay(days.first, language), last: monthDay(days.last, language), year: days.last.slice(0, 4) };
  return oneDay
    ? t("admin.products.seasonOneDay", { day: weekdayName(firstDay, language), ...dates })
    : t("admin.products.season", { firstDay: weekdayName(firstDay, language), lastDay: weekdayName(lastDay, language), ...dates });
}

/** One product's row: its name and Open linking to its Members, its badge, its kind line and how many spots are taken (`held`). */
export function ProductRow({ listed, held, t, language }: { listed: ListedProduct; held: number; t: Translator; language: Language }): ReactNode {
  const { product, badge } = listed;
  const members = adminProductPath(product.id, "members");
  const count = isPrepaid(product) ? t("admin.products.sold", { n: held, cap: product.cap }) : t("admin.members.taken", { n: held, cap: product.cap });
  return (
    <ListRow className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <strong className="font-semibold">
            <TextLink href={members}>{product.name}</TextLink>
          </strong>
          {badge && <Badge kind={badge}>{t(badge === "onSale" ? "admin.products.onSale" : "admin.products.ended")}</Badge>}
        </span>
        <span>{productKindLine(t, product, language)}</span>
        <Hint>{count}</Hint>
      </div>
      <Button kind="secondary" href={members}>
        {t("admin.products.open")}
      </Button>
    </ListRow>
  );
}
