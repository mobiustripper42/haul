import { LANGUAGES, type Language, type Translator } from "./i18n.js";
import type { SignupConfirmation } from "./ports/repository.js";
import type { ProductWithOptions } from "./products.js";

/**
 * A pickup week: its ordinary Sunday, the week's key (DEC-031), the days it is picked up, all `YYYY-MM-DD`, and whether those
 * days differ from its product's ordinary ones (issue 283), decided once, where the week is built.
 */
export type PickupWeek = { weekOf: string; firstDay: string; lastDay: string; moved: boolean };

/** A week an admin changed (`pickup_weeks`): closed when `closedAt` is set, moved when `firstDay`/`lastDay` are. */
export type ChangedWeek = { weekOf: string; closedAt: Date | null; note: string | null; firstDay: string | null; lastDay: string | null };

/** Cutoffs and pickup days are Cleveland's wall clock (DEC-017). */
const ZONE = "America/New_York";

const DAY_MS = 24 * 60 * 60 * 1000;

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** How far Cleveland's clock is from UTC at `instant`, in milliseconds (negative: behind). */
function offsetAt(instant: number): number {
  const at = new Date(Math.floor(instant / 1000) * 1000);
  const part = Object.fromEntries(wallClock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year ?? 0, (part.month ?? 1) - 1, part.day ?? 1, part.hour, part.minute, part.second) - at.getTime();
}

/** The instant a Cleveland wall clock reads `date` at `time`; "24:00:00" is the end of that day. */
function clevelandInstant(date: string, time: string): number {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const [hour = 0, minute = 0, second = 0] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  // The offset is read at the guess, so a wall time just across a clock change settles in two passes.
  let instant = wall;
  for (let pass = 0; pass < 2; pass++) instant = wall - offsetAt(instant);
  return instant;
}

/** Issue 283: a product's pickup days, as day counts from its week's Sunday. */
export type PickupDays = Pick<ProductWithOptions, "pickupFirstOffset" | "pickupLastOffset">;

/** Issue 283: a product's ordinary pickup days, counted from its week's Sunday; absent reads as 0 and 1, the Supper Club's. The one home of that default. */
export function ordinaryOffsets(product: PickupDays): { first: number; last: number } {
  return { first: product.pickupFirstOffset ?? 0, last: product.pickupLastOffset ?? 1 };
}

export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * A Sunday key and its changed row as a week: an ordinary week is the product's own days, counted from its Sunday (the
 * Supper Club's are the Sunday and the Monday after), a moved week its `firstDay` and `lastDay`. `moved` is whether
 * those days differ from the product's ordinary ones. The one home for that default; callers never add a day themselves.
 */
export function pickupWeek(product: PickupDays, weekOf: string, changed: ChangedWeek | null): PickupWeek {
  const { first, last } = ordinaryOffsets(product);
  const ordinaryFirst = addDays(weekOf, first);
  const ordinaryLast = addDays(weekOf, last);
  const moved = changed?.firstDay != null && changed.lastDay != null ? { firstDay: changed.firstDay, lastDay: changed.lastDay } : null;
  const firstDay = moved?.firstDay ?? ordinaryFirst;
  const lastDay = moved?.lastDay ?? ordinaryLast;
  return { weekOf, firstDay, lastDay, moved: firstDay !== ordinaryFirst || lastDay !== ordinaryLast };
}

/**
 * The first week the product has, as its Sunday key: the first Sunday on or after its first pickup date less its first
 * pickup day's offset, so the week's first pickup day is on or after the first pickup date. For a product whose first
 * pickup day comes after its week's Sunday the key is before `firstPickupDate`, so a read that starts at the product's
 * first week starts here, never at `firstPickupDate` (issue 283, DEC-065).
 */
export function firstWeek(product: ProductWithOptions): string {
  const earliest = addDays(product.firstPickupDate, -ordinaryOffsets(product).first);
  const isoWeekday = new Date(`${earliest}T00:00:00Z`).getUTCDay() || 7;
  return addDays(earliest, (7 - isoWeekday) % 7);
}

/**
 * The date of a week's cutoff: the product's cutoff weekday on or before the week's Sunday (`weekOf`). The
 * "Monday" in every "end of Monday" the calendar shows, and the date `checkMove` compares against; not the date
 * of `cutoffInstant`, which for a `24:00` cutoff falls on the next day.
 */
export function cutoffDate(product: ProductWithOptions, weekOf: string): string {
  return addDays(weekOf, product.cutoffWeekday - 7);
}

/** The instant a week's cutoff passes: the end of `cutoffDate`'s day for a `24:00` cutoff, in Cleveland. */
export function cutoffInstant(product: ProductWithOptions, weekOf: string): Date {
  return new Date(clevelandInstant(cutoffDate(product, weekOf), product.cutoffTime));
}

/** The first Sunday on or after the product's first Sunday whose cutoff has not passed at `now`, closed or not. */
function firstSundayOpenAt(product: ProductWithOptions, now: Date): string {
  let sunday = firstWeek(product);
  const cutoffOf = (pickup: string): number => cutoffInstant(product, pickup).getTime();

  // Weeks long past are skipped in one step, a week short of the answer.
  const weeksBehind = Math.floor((now.getTime() - cutoffOf(sunday)) / (7 * DAY_MS)) - 1;
  if (weeksBehind > 0) sunday = addDays(sunday, weeksBehind * 7);

  while (now.getTime() >= cutoffOf(sunday)) sunday = addDays(sunday, 7);
  return sunday;
}

/**
 * The first Sunday on or after the product's first pickup date whose cutoff has not passed (docs/SPEC.md §7.2,
 * §7.3), and that is not closed in `changed`, as a week. A Sunday's cutoff is the product's cutoff weekday and
 * time, on the latest such weekday on or before it. The cutoff is the ordinary Sunday's whatever `changed` says:
 * a week closed or moved after its cutoff has passed was already skipped by the cutoff.
 */
export function firstPickup(product: ProductWithOptions, now: Date, changed: ChangedWeek[]): PickupWeek {
  let sunday = firstSundayOpenAt(product, now);
  const byWeek = new Map(changed.map((week) => [week.weekOf, week]));
  while (byWeek.get(sunday)?.closedAt != null) sunday = addDays(sunday, 7);
  return pickupWeek(product, sunday, byWeek.get(sunday) ?? null);
}

/**
 * The latest Sunday key on or after the product's first Sunday whose `cutoffInstant` is at or before `now`, closed or
 * not (issue 134, DEC-034): the one week the charge run enrols. Null when none has passed.
 */
export function latestCutoffWeek(product: ProductWithOptions, now: Date): string | null {
  const latest = addDays(firstSundayOpenAt(product, now), -7);
  return latest >= firstWeek(product) ? latest : null;
}

/** Whether the week's last pickup day is before `today`, a Cleveland date (`YYYY-MM-DD`): its pickup is over. */
export function pickupOver(week: Pick<PickupWeek, "lastDay">, today: string): boolean {
  return week.lastDay < today;
}

/** A date's weekday as a word, as the locale writes it: "Saturday", "sábado". `pickupWhereLine` capitalises the line. */
export function weekdayName(date: string, language: Language): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(LANGUAGES[language].locale, { weekday: "long", timeZone: "UTC" });
}

/**
 * The done box's and the email's "where and when" line: today's line for an ordinary week, and a line naming
 * the days for a moved one (one day, or two).
 */
export function pickupWhereLine(t: Translator, week: PickupWeek, language: Language): string {
  if (!week.moved) return t("supperClub.box.pickupWhere");
  const line =
    week.firstDay === week.lastDay
      ? t("supperClub.box.pickupWhereMovedOneDay", { day: weekdayName(week.firstDay, language) })
      : t("supperClub.box.pickupWhereMoved", { first: weekdayName(week.firstDay, language), last: weekdayName(week.lastDay, language) });
  // Spanish weekday names come lowercase, and the line starts with one.
  return line.charAt(0).toLocaleUpperCase(LANGUAGES[language].locale) + line.slice(1);
}

/**
 * Issue 287: the share's first pickup line, its "where" line and its season line, the one home for `ShareBox` and the share
 * email so the page and the email can't disagree. The pickup day is the paid week's own (`confirmation.firstDay`); `lastDay`
 * is the season's last pickup day.
 */
export function sharePickupLines(
  t: Translator,
  confirmation: SignupConfirmation,
  lastDay: string,
  language: Language,
): { firstPickup: string; where: string; season: string } {
  const week = { weekOf: confirmation.pickupDate, firstDay: confirmation.firstDay, lastDay: confirmation.lastDay, moved: confirmation.moved };
  const day = weekdayName(confirmation.firstDay, language);
  return {
    firstPickup: firstPickupLine(t, week, language),
    where: t("csa.done.pickupWhere", { day }),
    season: t("csa.done.next.pickup", { day, first: monthDay(confirmation.firstDay, language), last: monthDay(lastDay, language) }),
  };
}

/** "First pickup: {date}", with the week's first day: the one home for the done box and the email. */
export function firstPickupLine(t: Translator, week: PickupWeek, language: Language): string {
  return t("supperClub.box.firstPickup", { date: formatPickupDate(week.firstDay, language) });
}

/**
 * A date's words with every space inside the date a non-breaking one (issue 257, DEC-059), so a line that wraps never
 * breaks a month from its day. The space after a weekday's comma stays breakable: a wrap may fall after the weekday
 * (issue 230).
 */
function held(words: string): string {
  const comma = words.indexOf(", ");
  return comma === -1 ? words.replaceAll(" ", "\u00a0") : `${words.slice(0, comma + 2)}${words.slice(comma + 2).replaceAll(" ", "\u00a0")}`;
}

/**
 * A pickup date as words, the short month by default: "Sunday, Jan 3" (issue 230); with the long month, "Sunday,
 * January 3". Either way its date is held together (`held`), so a line that wraps breaks after the weekday, never
 * between "Jan" and "3".
 */
export function formatPickupDate(date: string, language: Language, month: "long" | "short" = "short"): string {
  return held(
    new Date(`${date}T00:00:00Z`).toLocaleDateString(LANGUAGES[language].locale, {
      weekday: "long",
      month,
      day: "numeric",
      timeZone: "UTC",
    }),
  );
}

/** `instant`'s date on Cleveland's wall clock, `YYYY-MM-DD`. */
export function clevelandDate(instant: Date): string {
  const part = Object.fromEntries(wallClock.formatToParts(instant).map(({ type, value }) => [type, value]));
  return `${part.year}-${String(part.month).padStart(2, "0")}-${String(part.day).padStart(2, "0")}`;
}

/**
 * A week as the admin's calendar shows it (docs/SPEC.md §7.2): its days, its cutoff instant, what `pickup_weeks`
 * holds for it, and what the screen may offer. Issue 149.
 */
export type AdminWeek = PickupWeek & {
  cutoff: Date;
  closedAt: Date | null;
  note: string | null;
  /** Issue 283: the week with no changed row, its product's ordinary days: a closed week is titled by them. */
  ordinary: PickupWeek;
  cutoffPassed: boolean;
  canReopen: boolean;
};

/**
 * A member's next pickup: the first of `weeks` not closed and with `weekOf >= firstWeek`; null when there is none. Issue
 * 196: with `lockedOn`, the week their subscription's declined row is for, the week found when it is on or before it,
 * else null: a week up to the declined one was charged and is coming, a later one is locked and is not. Issue 202: `weeks`
 * may be endless (`weeksFrom`), so the read stops at the first week after `lockedOn`; `skipped` weeks are passed over, and
 * with `cutoffAhead` so is a week whose cutoff has passed.
 */
export function nextPickup(
  weeks: Iterable<AdminWeek>,
  firstWeek: string,
  lockedOn: string | null = null,
  options: { skipped?: readonly string[]; cutoffAhead?: boolean } = {},
): AdminWeek | null {
  for (const week of weeks) {
    if (lockedOn !== null && week.weekOf > lockedOn) return null;
    if (week.closedAt !== null || week.weekOf < firstWeek || options.skipped?.includes(week.weekOf)) continue;
    if (options.cutoffAhead && week.cutoffPassed) continue;
    return week;
  }
  return null;
}

/** A date as its month and day, as the locale writes them: "January 17", "17 de enero". */
export function monthDay(date: string, language: Language): string {
  return held(new Date(`${date}T00:00:00Z`).toLocaleDateString(LANGUAGES[language].locale, { month: "long", day: "numeric", timeZone: "UTC" }));
}

/**
 * A week's days as a title: an ordinary week is its two dates ("January 17 and 18"), or its one date when the product
 * is picked up on one day (issue 283); a moved one names its days ("Saturday, February 6 and Sunday, February 7"), and
 * a moved one-day week says so ("Sunday, February 7 only").
 */
export function weekTitle(t: Translator, week: PickupWeek, language: Language): string {
  if (week.moved) {
    if (week.firstDay === week.lastDay) return t("admin.weeks.titleOneDay", { day: formatPickupDate(week.firstDay, language, "long") });
    return t("admin.weeks.titleTwoDays", {
      first: formatPickupDate(week.firstDay, language, "long"),
      last: formatPickupDate(week.lastDay, language, "long"),
    });
  }
  if (week.firstDay === week.lastDay) return monthDay(week.firstDay, language);
  if (week.firstDay.slice(0, 7) !== week.lastDay.slice(0, 7)) {
    return t("admin.weeks.titleTwoDays", { first: monthDay(week.firstDay, language), last: monthDay(week.lastDay, language) });
  }
  return t("admin.weeks.titleSameMonth", {
    month: new Date(`${week.firstDay}T00:00:00Z`).toLocaleDateString(LANGUAGES[language].locale, { month: "long", timeZone: "UTC" }),
    first: Number(week.firstDay.slice(8)),
    last: Number(week.lastDay.slice(8)),
  });
}

/** How many weeks the admin's calendar lists. */
const CALENDAR_WEEKS = 12;

/** A week as the admin's calendar shows it: its days, its cutoff, what `pickup_weeks` holds for it, and what the screen may offer. */
function adminWeek(product: ProductWithOptions, now: Date, byWeek: Map<string, ChangedWeek>, weekOf: string): AdminWeek {
  const week = pickupWeek(product, weekOf, byWeek.get(weekOf) ?? null);
  const row = byWeek.get(weekOf);
  const cutoff = cutoffInstant(product, weekOf);
  const cutoffPassed = now.getTime() >= cutoff.getTime();
  const closedAt = row?.closedAt ?? null;
  return { ...week, cutoff, closedAt, note: row?.note ?? null, ordinary: pickupWeek(product, weekOf, null), cutoffPassed, canReopen: closedAt !== null && !cutoffPassed };
}

/** The earliest week whose last pickup day has not passed in Cleveland: the current week, as the calendar starts. */
function currentSunday(product: ProductWithOptions, today: string, byWeek: Map<string, ChangedWeek>): string {
  let sunday = firstWeek(product);
  // Weeks long past are skipped in one step, two short of the answer: a week's last day is taken to be at most 8 days after
  // its Sunday. A move holds that (`checkMove`); nothing holds a product's own last day (DEC-065), and a week whose last day
  // is further out would be skipped here.
  const weeksBehind = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${sunday}T00:00:00Z`)) / (7 * DAY_MS)) - 2;
  if (weeksBehind > 0) sunday = addDays(sunday, weeksBehind * 7);
  while (pickupOver(pickupWeek(product, sunday, byWeek.get(sunday) ?? null), today)) sunday = addDays(sunday, 7);
  return sunday;
}

/**
 * The weeks the admin's calendar lists (docs/SPEC.md §7.2): 12, from the earliest whose last pickup day has not
 * passed in Cleveland (the moved last day for a moved week), so a week past its cutoff and before its pickup is
 * still listed. Never a week before the product's first pickup date. A closed week keeps its move. With `from`, a
 * member's first week, the 12 start at the later of `from` and that week.
 */
export function upcomingWeeks(product: ProductWithOptions, now: Date, changed: ChangedWeek[], from?: string): AdminWeek[] {
  const byWeek = new Map(changed.map((week) => [week.weekOf, week]));
  const current = currentSunday(product, clevelandDate(now), byWeek);
  const sunday = from !== undefined && from > current ? from : current;
  return Array.from({ length: CALENDAR_WEEKS }, (_, i) => adminWeek(product, now, byWeek, addDays(sunday, i * 7)));
}

/**
 * Issue 202: every week from the current week (where `upcomingWeeks` starts), one after another without end, each built
 * as `upcomingWeeks` builds it.
 */
export function* weeksFrom(product: ProductWithOptions, now: Date, changed: ChangedWeek[]): Generator<AdminWeek> {
  const byWeek = new Map(changed.map((week) => [week.weekOf, week]));
  for (let sunday = currentSunday(product, clevelandDate(now), byWeek); ; sunday = addDays(sunday, 7)) yield adminWeek(product, now, byWeek, sunday);
}

/**
 * The weeks a member's History lists (issue 155): every week from `from` up to the latest whose last pickup day
 * has passed in Cleveland, newest first, each built as `upcomingWeeks` builds them; never a week before the
 * product's first pickup date.
 */
export function pastWeeks(product: ProductWithOptions, now: Date, changed: ChangedWeek[], from: string): AdminWeek[] {
  const byWeek = new Map(changed.map((week) => [week.weekOf, week]));
  const current = currentSunday(product, clevelandDate(now), byWeek);
  const first = from > firstWeek(product) ? from : firstWeek(product);
  const weeks: AdminWeek[] = [];
  for (let sunday = first; sunday < current; sunday = addDays(sunday, 7)) weeks.push(adminWeek(product, now, byWeek, sunday));
  return weeks.reverse();
}

/** How many past weeks the weekly lists offer (issue 142). */
export const PAST_LISTED_WEEKS = 2;

/**
 * The weeks the admin's weekly lists offer (issue 272), in calendar order: the `PAST_LISTED_WEEKS` most recent past
 * weeks, then the current week and the weeks after it, 12 in all, a closed week left out with no week added in its
 * place. `pastWeeks` holds the clamp at the product's first pickup, so near its start the list is shorter.
 */
export function listableWeeks(product: ProductWithOptions, now: Date, changed: ChangedWeek[]): AdminWeek[] {
  const past = pastWeeks(product, now, changed, firstWeek(product)).slice(0, PAST_LISTED_WEEKS).reverse();
  const ahead = upcomingWeeks(product, now, changed).slice(0, CALENDAR_WEEKS - PAST_LISTED_WEEKS);
  return [...past, ...ahead].filter((week) => week.closedAt === null);
}

/**
 * The week the weekly lists open on (issue 272): the first of `weeks` on or after the current week, so a closed current
 * week gives way to the next open one; else the first listed week. `weeks` are already open, so `nextPickup`'s closed
 * check changes nothing. The page and the dev seed both call it, so they agree.
 */
export function defaultListedWeek(product: ProductWithOptions, now: Date, changed: ChangedWeek[], weeks: AdminWeek[]): AdminWeek | undefined {
  const byWeek = new Map(changed.map((week) => [week.weekOf, week]));
  return nextPickup(weeks, currentSunday(product, clevelandDate(now), byWeek)) ?? weeks[0];
}

/** A listed week's title (issue 155): a closed week carries its ordinary days, its move waiting for a reopen. */
export function listedWeekTitle(t: Translator, week: AdminWeek, language: Language): string {
  return weekTitle(t, week.closedAt === null ? week : week.ordinary, language);
}

/** A real calendar date, `YYYY-MM-DD`: what a date input sends, and not a string that merely looks like one (`2026-02-32`). */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * The day a week's menu email goes out (issue 141): the first date after the week's cutoff date whose weekday is
 * `weekday`, Sunday 0. Never the cutoff date itself, so the cutoff's own weekday gives the week after.
 */
export function menuEmailDate(product: ProductWithOptions, weekOf: string, weekday: number): string {
  return addDays(cutoffDate(product, weekOf), ((weekday - product.cutoffWeekday + 6) % 7) + 1);
}

/** The next week's cutoff date: when the menu email says the week after is charged. */
export function nextCutoffDate(product: ProductWithOptions, weekOf: string): string {
  return cutoffDate(product, addDays(weekOf, 7));
}

/** The next week's ordinary first day, by the product's pickup days: a move's last day must come before it (issue 309, DEC-067). */
export function nextWeekFirstDay(product: PickupDays, weekOf: string): string {
  return pickupWeek(product, addDays(weekOf, 7), null).firstDay;
}

/**
 * Whether a week's pickup days may be `firstDay` and `lastDay` (docs/SPEC.md §7.2): the first after the week's
 * cutoff date, the last not before the first, and the last before the next week's ordinary first day, so a
 * week cannot run into the next week's ordinary days (issue 309, DEC-067). One fault, in that order.
 */
export function checkMove(
  product: ProductWithOptions,
  weekOf: string,
  firstDay: string,
  lastDay: string,
): "ok" | "beforeCutoff" | "order" | "overlapsNext" {
  if (firstDay <= cutoffDate(product, weekOf)) return "beforeCutoff";
  if (lastDay < firstDay) return "order";
  if (lastDay >= nextWeekFirstDay(product, weekOf)) return "overlapsNext";
  return "ok";
}

/** A date as a short label, held together: "Dec 1". */
export function formatShortDate(date: string, language: Language): string {
  return held(
    new Date(`${date}T00:00:00Z`).toLocaleDateString(LANGUAGES[language].locale, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  );
}
