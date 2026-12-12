import type { ReactElement } from "react";
import { cookies } from "next/headers";
import { lockedWeek } from "@core/account-weeks.js";
import { discountedProduct } from "@core/employee-discount.js";
import { mealLabel } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { listedWeekTitle, pickupWhereLine, weekTitle } from "@core/pickup-week.js";
import { CODE_TTL_MS } from "@core/sign-in/code.js";
import { switchWeek } from "@core/switch-meal.js";
import { BoldValue } from "../../components/ui/bold-value";
import { Button } from "../../components/ui/button";
import { ButtonRow } from "../../components/ui/button-row";
import { Card } from "../../components/ui/card";
import { Checkbox } from "../../components/ui/checkbox";
import { Heading } from "../../components/ui/heading";
import { Hint } from "../../components/ui/hint";
import { Notice } from "../../components/ui/notice";
import { Shell } from "../../components/ui/shell";
import { SizeRow } from "../../components/ui/size-row";
import { TwoColumns } from "../../components/ui/two-columns";
import { AccountFields, readDraft } from "../account-fields";
import { PersonBadge } from "../admin/person-badge";
import { getLanguage, getTranslator } from "../language";
import { MealPickers } from "../meal-pickers";
import { titled } from "../page-title";
import { ACCOUNT_CANCEL_PATH, ACCOUNT_CARD_PATH, ACCOUNT_PATH, ACCOUNT_SWITCH_OPEN, ACCOUNT_WEEKS_CUTOFF_ERROR } from "../paths";
import { loadShare } from "../csa/season";
import { getRepository } from "../services";
import { ACCOUNT_DRAFT_COOKIE } from "../session";
import { SiteHeader } from "../site-header";
import { CodeStep } from "../sign-in/code-step";
import { limitedNotice } from "../sign-in/limited-notice";
import { limitedMinutes } from "../sign-in/shared";
import { SUBSCRIPTION_BADGES } from "../subscription-badges";
import { CutoffNotice } from "./cutoff-notice";
import { declinedNotice } from "./declined-notice";
import { confirmEmailChange, keepOldEmail, resendEmailChange, saveDetails } from "./details-actions";
import { noSupperClubNotice } from "./no-supper-club-notice";
import { ProductEyebrow } from "./product-line";
import { ShareCard } from "./share-card";
import { holdsBoth, isShareOnly, requireAccount, type Subscribed } from "./subscriber";
import { switchMeal } from "./weeks/actions";
import { loadNextPickup, loadUpcomingRows } from "./weeks/rows";

export const generateMetadata = titled("account.title");

/**
 * The page's query (issue 219): `switch` opens the Supper Club card's pickers, `switchError` is the refusal a Switch sends
 * the member back with, and the rest is Your details' (issue 156): `error` naming the fields a save broke or the code
 * step's refusal, `sent` and `limited`. A save that works lands on `saved`, which the page no longer reads (issue 235).
 */
type Query = { switch?: string; switchError?: string; saved?: string; error?: string; sent?: string; limited?: string };

/**
 * A member's Your account (issue 219): their Supper Club, its next pickup and weekly price, and below it Your details,
 * the form, or, while an email change is pending and unexpired, the code step in its place. A member with no paid
 * subscription stays on the page (issue 260, DEC-055): the Notice from `noSupperClubNotice` and no Supper Club card, Your details as a subscriber sees it. The meal is the set of picks in effect for the next pickup week, with
 * a pending-switch line when a newer set starts after it; with no next pickup it is the newest set, and no line shows.
 * The price is the one stored on the subscription, not the price of its picks today. An active card holds Switch (with
 * `?switch=1` and a switch week listed, the pickers in a form posting that week to `switchMeal`, and neither of the other
 * two) and Update your card in a row, and a quiet Cancel below it (issue 238); a cancelled one shows the Notice
 * above its card, in the left column, with the last pickup and a Join again button (issue 238, now `noSupperClubNotice`'s), and a Cancelled badge, and
 * no next pickup, no where line, no charge line and no buttons in the card: no pickup or charge is coming from it, unless
 * a paid week is still to come, which the Notice names. An active one holding a declined row is locked (issue 196): its next pickup stands while the
 * declined week's is still to come, then one line says none is coming until the card is updated. A member with a paid
 * share in the current season (issue 288) gets the share card after the Supper Club card; with no Supper Club subscription
 * as well, no never-joined Notice and no menu-email checkbox, the stored value riding in a hidden field. Everything is in the
 * page's language (`getTranslator()`), never the member's email language.
 */
export default async function Account(): Promise<ReactElement>;
// Next reads a page's props from its last signature, which cannot be optional there, so the one without is first.
export default async function Account(props: { searchParams?: Promise<Query> }): Promise<ReactElement>;
export default async function Account({ searchParams }: { searchParams?: Promise<Query> } = {}): Promise<ReactElement> {
  const account = await requireAccount();
  const { member, confirmation } = account;
  const subscribed = confirmation && { member, product: account.product, confirmation };
  const cancelled = confirmation?.status === "cancelled";
  const repo = getRepository();
  const now = new Date();
  const [t, language, query, cookieStore, pendingChange, upcoming, share] = await Promise.all([
    getTranslator(),
    getLanguage(),
    searchParams,
    cookies(),
    repo.findEmailChange(member.id),
    // A cancelled subscription has no switch week and no pending line, so its weeks are not read, nor are a member's who never joined.
    subscribed === null || cancelled ? [] : loadUpcomingRows(subscribed, now),
    loadShare(member.id),
  ]);
  // Issue 288: a share holder with no Supper Club subscription sees neither the never-joined Notice nor the menu-email checkbox (menu emails go only to a Supper Club box).
  const shareOnly = isShareOnly(confirmation, share);
  const { switch: switchQuery, switchError, error, sent, limited } = query ?? {};
  const minutes = limitedMinutes(limited);
  const codeStep = pendingChange !== null && pendingChange.expiresAt.getTime() > Date.now();
  const noSupperClub = shareOnly ? null : await noSupperClubNotice(account, t, language, now);

  return (
    <>
      {await SiteHeader({ account: "none", current: "account" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <Heading>{t("account.title")}</Heading>
            <PersonBadge person={member} words={{ admin: t("admin.member.adminBadge"), employee: t("admin.member.employeeBadge") }} />
          </div>
          {subscribed && switchError === ACCOUNT_WEEKS_CUTOFF_ERROR && <CutoffNotice t={t} />}
          {minutes !== null && limitedNotice(language, minutes)}
          {/* Issue 230: side by side at lg and wider, Supper Club on the left; stacked below, Supper Club first. Issue 254: the card Notice, and the cancelled one (issue 238), are the first thing in the left column, so they stand above the Supper Club card at both widths. */}
          {TwoColumns({
            left: (
              <>
                {noSupperClub}
                {subscribed && (await supperClubCard(subscribed))}
                {share && ShareCard({ t, language, share })}
              </>
            ),
            right: (
              <Card width="fill">
                {codeStep ? (
                  await CodeStep({
                    heading: t("details.codeTitle"),
                    headingLevel: 2,
                    sentence: t("details.codeSent", { email: pendingChange.newEmail, minutes: CODE_TTL_MS / 60_000 }),
                    buttonLabel: t("createAccount.confirm"),
                    verify: confirmEmailChange,
                    resend: resendEmailChange,
                    backHref: ACCOUNT_PATH,
                    back: (
                      <form action={keepOldEmail}>
                        <Button kind="quiet" type="submit" back flush>
                          {t("details.keepOldEmail")}
                        </Button>
                      </form>
                    ),
                    invalid: error === "invalid",
                    invalidText: t("details.invalidCode"),
                    notice: error === "square" && <Notice icon="alert">{t("details.squareFailed")}</Notice>,
                    sent: sent === "1",
                    hint: t("createAccount.spam"),
                  })
                ) : (
                  <>
                    <Heading level={2}>{t("account.details")}</Heading>
                    <form key={detailsFormKey()} action={saveDetails} noValidate className="flex flex-col gap-6">
                      {await AccountFields({ values: detailsValues(), failing: failingFields(), emailHelp: "details.emailHelp" })}
                      {shareOnly ? (
                        // The box is hidden, so the stored value rides along: an absent field reads as off (details-actions.ts).
                        member.menuEmails && <input type="hidden" name="menuEmails" value="on" />
                      ) : (
                        <Checkbox name="menuEmails" defaultChecked={member.menuEmails} hint={t("details.menuEmailsHint")}>
                          {t("details.menuEmails")}
                        </Checkbox>
                      )}
                      {/* Issue 235: a refilled form holds what was not saved, so its Save is on from the start. */}
                      {failingFields().size > 0 ? (
                        <Button kind="primary" full type="submit">
                          {t("details.save")}
                        </Button>
                      ) : (
                        <Button kind="primary" full type="submit" untilChanged={t("details.saved")}>
                          {t("details.save")}
                        </Button>
                      )}
                    </form>
                  </>
                )}
              </Card>
            ),
          })}
        </div>
      </Shell>
    </>
  );

  /**
   * The Supper Club card and the declined Notice before it, for a member holding a subscription: everything about its next
   * pickup, meal and Switch. A member who never joined has neither (issue 260).
   */
  async function supperClubCard(subscribed: Subscribed): Promise<ReactElement> {
    const { product, confirmation } = subscribed;
    const next = cancelled ? null : await loadNextPickup(subscribed, now);
    // Issue 196: a subscription holding a declined row is locked once no week on or before the declined week is still coming.
    const locked = lockedWeek(confirmation) !== null && next === null;
    // Issue 145: an active subscription holding a declined row. Its week is still made while its pickup is to come, unless an admin closed it.
    const { declined, notice } = await declinedNotice(subscribed, next, t, language);
    const badge = SUBSCRIPTION_BADGES[declined ? "declined" : confirmation.status];

    // The meal is what the next pickup is made of; with no next pickup, the newest set, as it was before a switch could be pending.
    const meal = mealLabel(next === null ? confirmation.options : await repo.findOptionsForWeek(confirmation.subscriptionId, next.weekOf));
    // Issue 219, AC4: the newest set starts after the next pickup: it is pending, from the upcoming week it starts at.
    const startsAt = next !== null && confirmation.optionsFromWeek > next.weekOf ? upcoming.find((row) => row.week.weekOf === confirmation.optionsFromWeek) : undefined;

    const switchOn = switchWeek(upcoming, lockedWeek(confirmation));
    const switchesFrom = cancelled ? undefined : upcoming.find((row) => row.week.weekOf === switchOn);
    const open = switchQuery === ACCOUNT_SWITCH_OPEN && switchesFrom !== undefined;

    return (
      <>
        {notice}
        <Card width="fill">
          {holdsBoth(confirmation, share) && <ProductEyebrow name={product.name} />}
          {SizeRow({ label: meal, kind: badge.kind, children: t(badge.key) })}
          {next && (
            <>
              <p>{t("account.nextPickup", { week: weekTitle(t, next, language) })}</p>
              <p className="text-ink-muted">{pickupWhereLine(t, next, language)}</p>
            </>
          )}
          {locked && <p>{t("account.noPickupLocked")}</p>}
          {!cancelled && lockedWeek(confirmation) === null && !confirmation.needsCard && <p className="text-ink-muted">{t("supperClub.next.charge", { price: formatUsdWhole(confirmation.weeklyCents) })}</p>}
          {startsAt && (
            <Hint>
              <BoldValue line={(value) => t("account.pendingSwitch", { meal: value, week: listedWeekTitle(t, startsAt.week, language) })} value={mealLabel(confirmation.options)} />
            </Hint>
          )}
          {!cancelled &&
            (open ? (
              <form action={switchMeal} className="flex flex-col gap-5">
                <input type="hidden" name="week" value={switchesFrom.week.weekOf} />
                {MealPickers({ product: discountedProduct(product, account.discountPercent), selected: confirmation.choices, t })}
                <Hint>{t("account.weeks.switchApplies", { week: listedWeekTitle(t, switchesFrom.week, language) })}</Hint>
                <ButtonRow>
                  <Button kind="primary" type="submit">
                    {t("account.weeks.switchSave")}
                  </Button>
                  <Button kind="secondary" href={ACCOUNT_PATH}>
                    {t("account.weeks.switchCancel")}
                  </Button>
                </ButtonRow>
              </form>
            ) : (
              <>
                <ButtonRow>
                  {switchesFrom !== undefined && (
                    <Button kind="secondary" href={`${ACCOUNT_PATH}?switch=${ACCOUNT_SWITCH_OPEN}`}>
                      {t("account.weeks.switch")}
                    </Button>
                  )}
                  <Button kind="secondary" href={ACCOUNT_CARD_PATH}>
                    {t("account.card.title")}
                  </Button>
                </ButtonRow>
                <div className="flex">
                  <Button kind="quiet" href={ACCOUNT_CANCEL_PATH} flush>
                    {t("account.cancelLink")}
                  </Button>
                </div>
              </>
            ))}
        </Card>
      </>
    );
  }

  /** The form refills only after a save that broke a rule: `error` names its fields. */
  function failingFields(): Set<string> {
    return new Set(error === undefined || error === "invalid" || error === "square" ? [] : error.split(","));
  }

  /**
   * Your details' form is remounted by a save that lands, so its Save reads the new saved values as the baseline (issue 235):
   * two good saves in a row land on the same address, and nothing else would mount it again. A refilled form is another key from a saved one.
   */
  function detailsFormKey(): string {
    return JSON.stringify([failingFields().size > 0, member.menuEmails, detailsValues()]);
  }

  function detailsValues() {
    const stored = { firstName: member.firstName ?? "", lastName: member.lastName ?? "", email: member.email, phone: member.phone ?? "", language: member.language };
    // The draft cookie can have expired by the time the page loads; the member's stored values stand in for it.
    const draft = failingFields().size > 0 ? readDraft(cookieStore.get(ACCOUNT_DRAFT_COOKIE)?.value) : {};
    return Object.keys(draft).length > 0 ? draft : stored;
  }
}
