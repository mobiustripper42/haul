import { notFound } from "next/navigation";
import { resolveChoices } from "@core/choices.js";
import type { Language, Translator } from "@core/i18n.js";
import type { Member } from "@core/members.js";
import { clevelandDate, monthDay } from "@core/pickup-week.js";
import { isSoldOut, salesState, type ProductWithOptions } from "@core/products.js";
import { isChargeOut } from "@core/signup.js";
import type { PendingSignup } from "@core/ports/repository.js";
import { onSale, seasonPickupDays } from "@core/season.js";
import { Card } from "../../components/ui/card";
import { Notice } from "../../components/ui/notice";
import { SalesColumns } from "../../components/ui/sales-columns";
import { AlreadyCard } from "../already-card";
import { accountLegend, BuyForm } from "../buy-form";
import { cardEntrySettings } from "../card-entry-settings";
import { getLanguage, getTranslator } from "../language";
import { titled } from "../page-title";
import { PaymentSection } from "../payment-section";
import { ACCOUNT_PATH } from "../paths";
import { getFarmContactEmail, getRepository } from "../services";
import { getSignedInMember } from "../session";
import { signedInText } from "../signed-in-line";
import { SiteHeader } from "../site-header";
import { PAY_ERROR_SOLD_OUT, PAY_ERRORS, SUPPER_CLUB_FROM_PAY } from "../supper-club/paths";
import { boxOf, pickupWeekOf, picksOf } from "../supper-club/picks";
import { SoldOutCard } from "../supper-club/sold-out-card";
import { buyShare } from "./actions";
import { CsaInfo } from "./info-column";
import { BUY_ID, CSA_CONTINUE_PATH, CSA_PATH } from "./paths";
import { shareWording, sizeNameOf } from "./payment-wording";
import { findSeason } from "./season";

export const generateMetadata = titled("csa.buyTitle");

/**
 * The payment step for a signed-in member (issue 286), under the account step: the card, the price and its note, the consent
 * and the pay button, all from `PaymentSection`. The words for each size are made here by `shareWording`, so what is shown is
 * what the action stores; the first pickup is the first week still open (`firstPickup`). A share has one price and no weekly
 * one, so its text gives no `weeklyLabel` at all. Over a charge that is out (`out`, as on the Supper Club's page), the card form
 * for that row: its own size and price, its own week's first pickup, and no `payError=error`, which the retry notice above it
 * has already said.
 */
async function paymentSection({
  t,
  language,
  season,
  member,
  choices,
  query,
  out,
}: {
  t: Translator;
  language: Language;
  season: ProductWithOptions;
  member: Member;
  choices: Record<string, string>;
  query: Record<string, string | string[] | undefined>;
  out: PendingSignup | null;
}) {
  const first = await pickupWeekOf(getRepository(), season, out);
  const found = PAY_ERRORS.find((known) => known === query.payError);
  const sizeType = season.optionTypes[0];
  if (!sizeType) throw new Error(`The season "${season.name}" has no size option type`);
  return (
    <PaymentSection
      summary={out ? boxOf(season, out) : undefined}
      prices={season.optionTypes.map((type) => ({
        typeId: type.id,
        options: type.options.map((option) => ({ id: option.id, priceCents: option.priceCents })),
      }))}
      choices={choices}
      wordings={Object.fromEntries(
        sizeType.options.map((option) => [
          String(option.priceCents),
          shareWording(t, {
            priceCents: option.priceCents,
            sizeName: sizeNameOf(season, { [sizeType.id]: option.id }),
            firstPickup: first,
            language,
          }),
        ]),
      )}
      payError={out && found === "error" ? undefined : found}
      action={buyShare}
      text={{
        // Over a charge that is out there are no pickers above, so the steps start at 1.
        legend: t("supperClub.paymentLegend", { n: (out ? 0 : season.optionTypes.length) + 2 }),
        cardLabel: t("supperClub.cardLabel"),
        cardHint: t("csa.pay.cardHint"),
        testCard: t("supperClub.testCard"),
        cardFailed: t("supperClub.cardFailed"),
        cardRefused: t("supperClub.cardRefused"),
        cardLoading: t("supperClub.cardLoading"),
        todayLabel: t("csa.pay.todayLabel"),
        consentError: t("csa.pay.consentError"),
        declined: t("supperClub.payDeclined"),
        error: t("supperClub.payError"),
        capHint: t("csa.pay.capHint"),
      }}
      card={cardEntrySettings(member)}
    />
  );
}

/**
 * The summer CSA's sales page (issue 285): the farm's words and two photos on the left, and on the right the buy card, with
 * the size picker, the account step and, for a signed-in member, the payment step (issue 286). The card is replaced, each
 * decided by the repository and never by the URL, by the sold-out card at the cap (with a notice after a refused pay), and
 * by the same card with other words when the season is not on sale (`onSale`: not open yet, closed, or its first pickup past
 * its last week). A member who holds a share sees the already card in the buy card's place (issue 267), before either. The season is the one charged up front (`findSeason`);
 * with none to show the page is Not Found.
 */
export default async function Csa({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [t, language, query, member] = await Promise.all([getTranslator(), getLanguage(), searchParams, getSignedInMember()]);
  const season = await findSeason();
  if (!season) notFound();
  const days = seasonPickupDays(season);
  if (!days) throw new Error(`The season "${season.name}" has no last pickup date`);
  const repo = getRepository();

  const holdsShare = member !== null && (await repo.findActiveSubscription(member.id, season.id)) !== null;
  const pending = member ? await repo.findPendingSignup(member.id, season.id) : null;
  // The charge went out and no answer came back: the member enters their card again, for the row's size.
  const stranded = pending !== null && isChargeOut(pending) ? pending : null;

  const now = new Date();
  const sales = onSale(season, now, await repo.listChangedWeeks(season.id, clevelandDate(now)));
  const email = getFarmContactEmail();
  let right;
  if (holdsShare) {
    right = await AlreadyCard({
      title: t("csa.already.title"),
      href: ACCOUNT_PATH,
      label: t("supperClub.done.account"),
      fromPay: query.from === SUPPER_CLUB_FROM_PAY,
      id: BUY_ID,
    });
  } else if (sales === "not_open" && season.salesOpen) {
    right = (
      <SoldOutCard
        t={t}
        title={t("csa.notOpen.title")}
        body={t("csa.notOpen.body", { date: monthDay(clevelandDate(season.salesOpen), language) })}
        email={email}
        id={BUY_ID}
      />
    );
  } else if (sales !== "open") {
    // Closed, or not open with no date to name: never the buy form, which `signUp` would refuse. The closing date when the
    // sales window closed it; the after-last-pickup guard has none to name.
    const body =
      salesState(season, now) === "closed" && season.salesClose
        ? t("csa.closed.body", { date: monthDay(clevelandDate(season.salesClose), language) })
        : t("csa.closed.bodyNoDate");
    right = <SoldOutCard t={t} title={t("csa.closed.title")} body={body} email={email} id={BUY_ID} />;
  } else if (!stranded && isSoldOut(season, await repo.countHeldSpots(season.id))) {
    right = (
      <SoldOutCard
        t={t}
        title={t("csa.soldOut.title")}
        body={t("csa.soldOut.body")}
        {...(query.payError === PAY_ERROR_SOLD_OUT ? { notice: t("csa.soldOut.notice") } : {})}
        email={email}
        id={BUY_ID}
      />
    );
  } else {
    const choices = resolveChoices(season, query);
    right = (
      <Card width="fill" id={BUY_ID}>
        <p className="font-display text-heading text-teal">{t("csa.buyTitle")}</p>
        {member && stranded ? (
          <>
            {accountLegend(t, 1)}
            <p>{signedInText(t, member)}</p>
            <Notice icon="alert">{t("supperClub.retryNotice")}</Notice>
            {await paymentSection({
              t,
              language,
              season,
              member,
              choices: (await picksOf(repo, member.id, season)) ?? choices,
              query,
              out: stranded,
            })}
          </>
        ) : (
          <>
            {BuyForm({
              t,
              product: season,
              selected: choices,
              member,
              path: CSA_PATH,
              continuePath: CSA_CONTINUE_PATH,
              priceKey: "csa.price",
              hint: t("csa.seasonHint", { first: monthDay(days.first, language), last: monthDay(days.last, language) }),
              prompt: t("csa.accountPrompt"),
            })}
            {member && query.payError === "unknown" && <Notice icon="alert">{t("supperClub.retryNotice")}</Notice>}
            {member && (await paymentSection({ t, language, season, member, choices, query, out: null }))}
          </>
        )}
      </Card>
    );
  }

  return (
    <>
      {await SiteHeader({ account: "sign-in", current: "csa" })}
      {SalesColumns({ pane: holdsShare, left: CsaInfo({ t, language, days }), children: right })}
    </>
  );
}
