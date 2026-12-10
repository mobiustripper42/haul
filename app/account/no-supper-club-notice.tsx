import type { ReactElement } from "react";
import type { Language, MessageKey, Translator } from "@core/i18n.js";
import { listedWeekTitle } from "@core/pickup-week.js";
import { Button } from "../../components/ui/button";
import { Heading } from "../../components/ui/heading";
import { Notice } from "../../components/ui/notice";
import { Shell } from "../../components/ui/shell";
import { ACCOUNT_PATH } from "../paths";
import { SiteHeader } from "../site-header";
import { SUPPER_CLUB_PATH } from "../supper-club/paths";
import type { Account } from "./subscriber";
import { loadLastPickup } from "./weeks/rows";

/**
 * Issue 260: the Notice of a member with no active subscription, on Your account, Update your card and Cancel the Supper Club.
 * Null for an active subscription. A cancelled one gets the cancelled Notice (issue 238): its last pickup line when there is one,
 * and a Join again button. A member who never joined gets the no-product Notice (issue 98). Called inline, as `declinedNotice` is.
 */
export async function noSupperClubNotice(account: Account, t: Translator, language: Language, now: Date): Promise<ReactElement | null> {
  const { product, confirmation } = account;
  if (confirmation === null) return noProductNotice(t);
  if (confirmation.status !== "cancelled") return null;
  const last = await loadLastPickup(product, confirmation.subscriptionId, now);
  const lastLine = last && t(last.passed ? "account.lastPickupWas" : "account.lastPickupIs", { week: listedWeekTitle(t, last.week, language) });
  return (
    <Notice
      icon="info"
      lead={t("account.cancelledNotice")}
      action={
        <Button kind="secondary" href={SUPPER_CLUB_PATH}>
          {t("account.cancel.joinAgainLink")}
        </Button>
      }
    >
      {[lastLine, t("account.cancel.nothingMore"), t("account.cancel.joinAgain")].filter(Boolean).join(" ")}
    </Notice>
  );
}

/** The info Notice with the never-joined lead, `body`, and a secondary button to join the Supper Club. */
export function joinNotice(t: Translator, body: MessageKey): ReactElement {
  return (
    <Notice
      icon="info"
      lead={t("account.noSupperClub")}
      action={
        <Button kind="secondary" href={SUPPER_CLUB_PATH}>
          {t("supperClub.joinTitle")}
        </Button>
      }
    >
      {t(body)}
    </Notice>
  );
}

/** Issue 98: the info Notice of a member with no product, naming none, with one secondary button to `/`, the landing page. */
export function noProductNotice(t: Translator): ReactElement {
  return (
    <Notice
      icon="info"
      lead={t("account.noProduct")}
      action={
        <Button kind="secondary" href="/">
          {t("account.noProductLink")}
        </Button>
      }
    >
      {t("account.noProductBody")}
    </Notice>
  );
}

/**
 * Issue 289: the Notice a share-only member gets on Update your card (`"card"`) or Cancel (`"cancel"`). On the card page a share has no
 * card to update, so the Notice is a plain one with no button; on Cancel it is the join Notice with the share's body.
 */
export function shareNotice(t: Translator, page: "card" | "cancel"): ReactElement {
  if (page === "cancel") return joinNotice(t, "account.cancel.shareBody");
  return (
    <Notice icon="info" lead={t("account.card.shareLead")}>
      {t("account.card.shareBody")}
    </Notice>
  );
}

/**
 * Issue 260: the one page `/account/card` and `/account/cancel` draw for a member with no active subscription: the header marking Your
 * account, the quiet back button to it, the page's own heading, then the Notice. Nothing else.
 */
export async function noSupperClubPage(t: Translator, heading: MessageKey, notice: ReactElement): Promise<ReactElement> {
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
          <Heading>{t(heading)}</Heading>
          {notice}
        </div>
      </Shell>
    </>
  );
}
