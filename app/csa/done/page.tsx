import { redirect } from "next/navigation";
import { seasonPickupDays } from "@core/season.js";
import { Button } from "../../../components/ui/button";
import { Heading } from "../../../components/ui/heading";
import { SalesColumns } from "../../../components/ui/sales-columns";
import { getLanguage, getTranslator } from "../../language";
import { titled } from "../../page-title";
import { ACCOUNT_PATH } from "../../paths";
import { getRepository } from "../../services";
import { getSignedInMember } from "../../session";
import { SiteHeader } from "../../site-header";
import { FARM_SITE_URL } from "../../supper-club/paths";
import { CsaInfo } from "../info-column";
import { CSA_PATH } from "../paths";
import { findSeason } from "../season";
import { ShareBox } from "../share-box";

export const generateMetadata = titled("csa.done.title");

/**
 * The share's confirmation (issue 286), in the sales page's right pane at `lg` and wider and alone below it, as the Supper
 * Club's is. It is for a member with a share: a visitor, and a member with none, are sent to /csa.
 */
export default async function CsaDone() {
  const [t, language, member] = await Promise.all([getTranslator(), getLanguage(), getSignedInMember()]);
  if (!member) redirect(CSA_PATH);
  const season = await findSeason();
  if (!season) redirect(CSA_PATH);
  const confirmation = await getRepository().findSignupConfirmation(member.id, season.id);
  const days = seasonPickupDays(season);
  if (!confirmation || !days) redirect(CSA_PATH);

  return (
    <>
      {await SiteHeader({ account: "sign-in" })}
      {SalesColumns({
        pane: true,
        left: CsaInfo({ t, language, days }),
        children: (
          <div className="pane-done">
            <div className="flex flex-col items-start gap-3">
              <svg role="img" aria-label={t("supperClub.done.mark")} width="44" height="44" viewBox="0 0 48 48" fill="none">
                <circle cx="24" cy="24" r="22" className="fill-sage-soft" />
                <path d="M15 24.5l6 6 12-13" className="stroke-success" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <Heading>{t("csa.done.title")}</Heading>
              <p className="text-ink-muted wrap-anywhere">
                {member.firstName === null
                  ? t("csa.done.thanksNoName", { email: member.email })
                  : t("csa.done.thanks", { firstName: member.firstName, email: member.email })}
              </p>
            </div>
            <ShareBox t={t} language={language} confirmation={confirmation} lastDay={days.last} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button kind="primary" href={ACCOUNT_PATH}>
                {t("supperClub.done.account")}
              </Button>
              <Button kind="quiet" href={FARM_SITE_URL} flush>
                {t("supperClub.done.back")}
              </Button>
            </div>
          </div>
        ),
      })}
    </>
  );
}
