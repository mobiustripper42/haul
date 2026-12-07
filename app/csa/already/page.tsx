import { redirect } from "next/navigation";
import { seasonPickupDays } from "@core/season.js";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { Hint } from "../../../components/ui/hint";
import { SalesColumns } from "../../../components/ui/sales-columns";
import { getLanguage, getTranslator } from "../../language";
import { titled } from "../../page-title";
import { ACCOUNT_PATH } from "../../paths";
import { getRepository } from "../../services";
import { getSignedInMember } from "../../session";
import { SiteHeader } from "../../site-header";
import { SUPPER_CLUB_FROM_PAY } from "../../supper-club/paths";
import { CsaInfo } from "../info-column";
import { CSA_PATH } from "../paths";
import { findSeason } from "../season";

export const generateMetadata = titled("csa.already.title");

/**
 * What a member who already holds a share is told (issue 286), in the sales page's right pane, as the Supper Club's already
 * page is. A member with no share, or a visitor, is sent to /csa. "Nothing was charged." shows only with the Pay mark
 * (`?from=pay`), which a refused Pay carries. Viewing it records nothing: the event is `signUp`'s, when a pay is submitted anyway.
 */
export default async function CsaAlready({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const [t, language, member, { from }] = await Promise.all([getTranslator(), getLanguage(), getSignedInMember(), searchParams]);
  if (!member) redirect(CSA_PATH);
  const season = await findSeason();
  if (!season) redirect(CSA_PATH);
  const days = seasonPickupDays(season);
  if (!days || !(await getRepository().findSignupConfirmation(member.id, season.id))) redirect(CSA_PATH);

  return (
    <>
      {await SiteHeader({ account: "sign-in" })}
      {SalesColumns({
        pane: true,
        left: CsaInfo({ t, language, days }),
        children: (
          <Card width="pane">
            <p className="font-display text-heading text-teal">{t("csa.already.title")}</p>
            {from === SUPPER_CLUB_FROM_PAY && <Hint>{t("supperClub.already.nothing")}</Hint>}
            <div className="flex">
              <Button kind="primary" href={ACCOUNT_PATH}>
                {t("supperClub.done.account")}
              </Button>
            </div>
          </Card>
        ),
      })}
    </>
  );
}
