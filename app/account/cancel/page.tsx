import { listedWeekTitle } from "@core/pickup-week.js";
import { Button } from "../../../components/ui/button";
import { ButtonRow } from "../../../components/ui/button-row";
import { Card } from "../../../components/ui/card";
import { Heading } from "../../../components/ui/heading";
import { Notice } from "../../../components/ui/notice";
import { Shell } from "../../../components/ui/shell";
import { getLanguage, getTranslator } from "../../language";
import { titled } from "../../page-title";
import { ACCOUNT_PATH, ACCOUNT_WEEKS_PATH } from "../../paths";
import { loadShare } from "../../csa/season";
import { getRepository } from "../../services";
import { SiteHeader } from "../../site-header";
import { noSupperClubNotice, noSupperClubPage, shareNotice } from "../no-supper-club-notice";
import { isShareOnly, requireAccount } from "../subscriber";
import { loadLastPickup } from "../weeks/rows";
import { cancelSubscription } from "./actions";

export const generateMetadata = titled("account.cancel.title");

/**
 * The member's cancel confirm (issue 139): what a cancel leaves them with, their last pickup (a week already paid for
 * is still made) and the week credits the farm refunds by hand (DEC-005), and the button that cancels. Only an active
 * subscription reaches it: a member with no active subscription, cancelled or never joined, stays here and gets the back link,
 * the heading and their Notice (issue 260, DEC-055).
 */
export default async function CancelSupperClub() {
  const account = await requireAccount();
  const now = new Date();
  const [t, language] = await Promise.all([getTranslator(), getLanguage()]);
  // Issue 289: a share holder with no Supper Club subscription can't cancel a share.
  if (account.confirmation === null && isShareOnly(account.confirmation, await loadShare(account.member.id))) return noSupperClubPage(t, "account.cancel.title", shareNotice(t, "cancel"));
  const noSupperClub = await noSupperClubNotice(account, t, language, now);
  if (noSupperClub) return noSupperClubPage(t, "account.cancel.title", noSupperClub);
  const { product, confirmation } = account;
  // The Notice is null only for an active subscription.
  if (confirmation === null) throw new Error("a member with no subscription has a Notice");
  const repo = getRepository();
  const [last, ledger] = await Promise.all([loadLastPickup(product, confirmation.subscriptionId, now), repo.listMemberWeeks(confirmation.subscriptionId)]);
  // The last pickup is a sentence only while a paid week is still to come: one already passed is no news to the member.
  const stillToCome = last !== null && !last.passed ? last.week : null;
  const credits = ledger.weekCredits.length;

  return (
    <>
      {await SiteHeader({ account: "none", current: "account" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex">
            <Button kind="quiet" href={ACCOUNT_PATH} back flush>
              {t("header.yourAccount")}
            </Button>
          </div>
          <Heading>{t("account.cancel.title")}</Heading>
          <Card width="fill">
            <p>
              {stillToCome && `${t("account.cancel.lastPickup", { week: listedWeekTitle(t, stillToCome, language) })} `}
              {t("account.cancel.nothingMore")}
            </p>
            <p>
              {t("account.cancel.joinAgain")} {t("account.cancel.skipInstead")}
            </p>
            {credits > 0 && (
              <Notice icon="info" lead={credits === 1 ? t("account.cancel.creditOne") : t("account.cancel.creditMany", { n: credits })}>
                {t("account.cancel.refund")}
              </Notice>
            )}
            <form action={cancelSubscription}>
              <ButtonRow>
                <Button kind="primary" type="submit">
                  {t("account.cancel.confirm")}
                </Button>
                <Button kind="quiet" href={ACCOUNT_WEEKS_PATH}>
                  {t("account.cancel.skipWeeks")}
                </Button>
              </ButtonRow>
            </form>
          </Card>
        </div>
      </Shell>
    </>
  );
}
