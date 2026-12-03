import { notFound } from "next/navigation";
import { resolveChoices } from "@core/choices.js";
import { monthDay } from "@core/pickup-week.js";
import { isSoldOut } from "@core/products.js";
import { seasonPickupDays } from "@core/season.js";
import { Card } from "../../components/ui/card";
import { SalesColumns } from "../../components/ui/sales-columns";
import { BuyForm } from "../buy-form";
import { getLanguage, getTranslator } from "../language";
import { titled } from "../page-title";
import { getFarmContactEmail, getRepository } from "../services";
import { getSignedInMember } from "../session";
import { SiteHeader } from "../site-header";
import { SoldOutCard } from "../supper-club/sold-out-card";
import { CsaInfo } from "./info-column";
import { CSA_CONTINUE_PATH, CSA_PATH } from "./paths";
import { findSeason } from "./season";

export const generateMetadata = titled("csa.buyTitle");

/**
 * The summer CSA's sales page (issue 285): the farm's words and two photos on the left, and on the right the buy card, with
 * the size picker and the account step; at the cap the sold-out card stands in the card's place, decided by the count and
 * never by the URL. The season is the one charged up front (`findSeason`); with none to show the page is Not Found. Paying
 * is a later task: a signed-in member sees their name under the account step and nothing to press.
 */
export default async function Csa({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [t, language, query, member] = await Promise.all([getTranslator(), getLanguage(), searchParams, getSignedInMember()]);
  const season = await findSeason();
  if (!season) notFound();
  const days = seasonPickupDays(season);
  if (!days) throw new Error(`The season "${season.name}" has no last pickup date`);

  const right = isSoldOut(season, await getRepository().countHeldSpots(season.id)) ? (
    <SoldOutCard t={t} title={t("csa.soldOut.title")} body={t("csa.soldOut.body")} email={getFarmContactEmail()} />
  ) : (
    <Card width="fill">
      <p className="font-display text-heading text-teal">{t("csa.buyTitle")}</p>
      {BuyForm({
        t,
        product: season,
        selected: resolveChoices(season, query),
        member,
        path: CSA_PATH,
        continuePath: CSA_CONTINUE_PATH,
        priceKey: "csa.price",
        hint: t("csa.seasonHint", { first: monthDay(days.first, language), last: monthDay(days.last, language) }),
        prompt: t("csa.accountPrompt"),
      })}
    </Card>
  );

  return (
    <>
      {await SiteHeader({ account: "sign-in" })}
      {SalesColumns({ pane: false, left: CsaInfo({ t, language, days }), children: right })}
    </>
  );
}
