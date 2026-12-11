import type { ReactNode } from "react";
import type { HistoryRow } from "@core/account-weeks.js";
import type { Language, Translator } from "@core/i18n.js";
import { mealLabel } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { listedWeekTitle } from "@core/pickup-week.js";
import type { MemberWeeks } from "@core/ports/repository.js";
import { Badge } from "../../../components/ui/badge";
import { Card } from "../../../components/ui/card";
import { Heading } from "../../../components/ui/heading";
import { WeekList, type WeekListRow } from "../../../components/ui/week-list";
import { productLine } from "../product-line";
import { MARKER_BADGES } from "../week-markers";

/** The key of a History row's one status line. */
const LINES = {
  signup: "account.history.signup",
  paid: "account.marker.paid",
  closed: "account.marker.closed",
  closedPaid: "account.history.closedPaid",
  skipped: "account.weeks.skipped",
  weekCredit: "account.weeks.weekCredit",
  locked: "account.history.locked",
  declined: "account.history.declined",
} as const satisfies Record<HistoryRow["line"], string>;

/**
 * A member's History (issue 155), the right column of Upcoming weeks (issue 243): their past weeks, newest first, from the
 * ledger. Read only. With no past week its card holds one line saying so. Issue 289: a `share` row is listed. Issue 290: it sits by
 * its paid day among the weeks, above the first one before that day, and with a `product` (a member holding both) each week's first
 * line is the product line, the meal on a paid week. Called inline, `{History({ ... })}`.
 */
export function History({
  past,
  ledger,
  t,
  language,
  share,
  product,
}: {
  past: HistoryRow[];
  ledger: MemberWeeks;
  t: Translator;
  language: Language;
  share?: { row: WeekListRow; paidOn: string };
  product?: string;
}): ReactNode {
  // Each paid week shows the picks it was charged for: the set in effect for that week (issue 138), never the newest.
  const mealOf = new Map(ledger.paid.map((row) => [row.weekOf, mealLabel(row.options)]));
  const weeks: WeekListRow[] = past.map((row) => {
    const meal = mealOf.get(row.week.weekOf);
    return {
      id: row.week.weekOf,
      title: listedWeekTitle(t, row.week, language),
      lines: product === undefined ? [...(meal === undefined ? [] : [meal]), t(LINES[row.line])] : [productLine(t, product, meal), t(LINES[row.line])],
      amount: formatUsdWhole(row.amountCents ?? 0),
      badge: <Badge kind={MARKER_BADGES[row.marker].kind}>{t(MARKER_BADGES[row.marker].key)}</Badge>,
    };
  });
  // Newest first: the share goes above the first week dated before its paid day, so a week on that day stays above it.
  const at = share === undefined ? -1 : past.findIndex((row) => row.week.weekOf < share.paidOn);
  const rows = share === undefined ? weeks : [...weeks.slice(0, at === -1 ? weeks.length : at), share.row, ...weeks.slice(at === -1 ? weeks.length : at)];

  return (
    <>
      <Heading level={2} look="title">
        {t("account.history.title")}
      </Heading>
      <Card width="fill">
        <WeekList rows={rows} empty={t("account.history.empty")} />
      </Card>
    </>
  );
}
