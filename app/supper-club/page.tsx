import { resolveChoices } from "@core/choices.js";
import { discountedCents, discountedProduct, memberDiscountPercent } from "@core/employee-discount.js";
import type { Translator } from "@core/i18n.js";
import type { Member } from "@core/members.js";
import { isSoldOut, pricesOf, requireSupperClub, type ProductWithOptions } from "@core/products.js";
import { isChargeOut } from "@core/signup.js";
import type { PendingSignup } from "@core/ports/repository.js";
import { Card } from "../../components/ui/card";
import { Notice } from "../../components/ui/notice";
import { AlreadyCard } from "../already-card";
import { accountLegend, BuyForm } from "../buy-form";
import { cardEntrySettings } from "../card-entry-settings";
import { getLanguage, getTranslator } from "../language";
import { getFarmContactEmail, getRepository } from "../services";
import { ACCOUNT_WEEKS_PATH } from "../paths";
import { getSignedInMember } from "../session";
import { signedInText } from "../signed-in-line";
import { PaymentSection } from "../payment-section";
import { JoinPage } from "./join-page";
import { paymentWording } from "./payment-wording";
import { joinSupperClub } from "./actions";
import { boxOf, pickupWeekOf, picksOf } from "./picks";
import { PAY_ERROR_SOLD_OUT, PAY_ERRORS, SUPPER_CLUB_FROM_PAY, SUPPER_CLUB_PATH } from "./paths";
import { SoldOutCard } from "./sold-out-card";
import { titled } from "../page-title";

export const generateMetadata = titled("supperClub.joinTitle");

/**
 * Section 4: the words for every price the picks can come to, made here so what is shown is what is stored. Over a charge
 * that is out (`out`), the card form for that row: its picks, named in the price panel, its week, and no `payError=error`,
 * which the retry notice above it has already said.
 */
async function paymentSection({
  t,
  product,
  member,
  choices,
  query,
  out,
  discountPercent,
}: {
  t: Translator;
  product: ProductWithOptions;
  member: Member;
  choices: Record<string, string>;
  query: Record<string, string | string[] | undefined>;
  out: PendingSignup | null;
  /** Issue 316: the percent the member pays less, 0 for none; each wording is built from the sum less it. */
  discountPercent: number;
}) {
  const language = await getLanguage();
  const found = PAY_ERRORS.find((known) => known === query.payError);
  const payError = out && found === "error" ? undefined : found;
  const pickupDay = (await pickupWeekOf(getRepository(), product, out)).firstDay;
  return (
    <PaymentSection
      summary={out ? boxOf(product, out) : undefined}
      prices={product.optionTypes.map((type) => ({
        typeId: type.id,
        options: type.options.map((option) => ({ id: option.id, priceCents: option.priceCents })),
      }))}
      choices={choices}
      wordings={Object.fromEntries(
        pricesOf(product).map((fullCents) => [
          String(fullCents),
          paymentWording(t, { priceCents: discountedCents(fullCents, discountPercent), discountPercent, firstPickup: pickupDay, language }),
        ]),
      )}
      payError={payError}
      action={joinSupperClub}
      text={{
        // Over a charge that is out there are no pickers above, so the steps start at 1.
        legend: t("supperClub.paymentLegend", { n: (out ? 0 : product.optionTypes.length) + 2 }),
        cardLabel: t("supperClub.cardLabel"),
        cardHint: t("supperClub.cardHint"),
        testCard: t("supperClub.testCard"),
        cardFailed: t("supperClub.cardFailed"),
        cardRefused: t("supperClub.cardRefused"),
        cardLoading: t("supperClub.cardLoading"),
        todayLabel: t("supperClub.todayLabel"),
        weeklyLabel: t("supperClub.weeklyLabel"),
        consentError: t("supperClub.consentError"),
        declined: t("supperClub.payDeclined"),
        error: t("supperClub.payError"),
        capHint: t("supperClub.capHint"),
      }}
      card={cardEntrySettings(member)}
    />
  );
}

/**
 * The Supper Club: `JoinPage`'s frame (the header, the farm's copy), then a card with one picker per option
 * type of the product, so an option type added in data adds a picker. The pickers and both account buttons
 * are one GET form to `/supper-club/continue`, which keeps the choices through sign-in; signed in, the form
 * is a GET to this page, so Enter on a radio keeps the choices and never reaches sign-in, and the payment
 * section is its own POST form after it. A member who already has a subscription sees the already card in the pane, in
 * place, picks discarded (issue 267); one whose payment got no answer sees the card form over the row's picks instead of the pickers, with the
 * retry notice, decided by their pending row and never by the URL. At the cap everyone else sees the sold-out card
 * in the Join card's place, decided by the count and never by the URL.
 */
export default async function SupperClub({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, query, member] = await Promise.all([getTranslator(), searchParams, getSignedInMember()]);
  const repo = getRepository();
  const product = await requireSupperClub(repo);

  if (member && (await repo.findActiveSubscription(member.id, product.id))) {
    return await JoinPage({
      pane: "already",
      children: await AlreadyCard({
        title: t("supperClub.already.title"),
        href: ACCOUNT_WEEKS_PATH,
        label: t("account.weeks.title"),
        fromPay: query.from === SUPPER_CLUB_FROM_PAY,
      }),
    });
  }
  const pending = member ? await repo.findPendingSignup(member.id, product.id) : null;
  // The charge went out and no answer came back: the member enters their card again, for the row's picks.
  const stranded = pending !== null && isChargeOut(pending) ? pending : null;

  // The cap is read from the count, never the URL. A stranded payment holds its own spot, so it is never sold out.
  if (!stranded && isSoldOut(product, await repo.countHeldSpots(product.id))) {
    return await JoinPage({
      pane: "none",
      children: (
        <SoldOutCard
          t={t}
          title={t("supperClub.soldOut.title")}
          body={t("supperClub.soldOut.body")}
          {...(query.payError === PAY_ERROR_SOLD_OUT ? { notice: t("supperClub.soldOut.notice") } : {})}
          email={getFarmContactEmail()}
        />
      ),
    });
  }

  const choices = resolveChoices(product, query);
  // Issue 316: a visitor, and anyone who is not an employee, sees full prices; the full-price product still keys the wordings.
  const discountPercent = member ? await memberDiscountPercent(repo, member) : 0;

  return await JoinPage({
    pane: "none",
    children: (
      <Card width="fill">
        <p className="font-display text-heading text-teal">{t("supperClub.joinTitle")}</p>
        {member && stranded ? (
          <>
            {accountLegend(t, 1)}
            <p>{signedInText(t, member)}</p>
            <Notice icon="alert">{t("supperClub.retryNotice")}</Notice>
            {await paymentSection({ t, product, member, choices: (await picksOf(repo, member.id, product)) ?? choices, query, out: stranded, discountPercent })}
          </>
        ) : (
          <>
            {BuyForm({
              t,
              product: discountedProduct(product, discountPercent),
              selected: choices,
              member,
              path: SUPPER_CLUB_PATH,
              continuePath: "/supper-club/continue",
              hint: t("supperClub.switchHelp"),
              prompt: t("supperClub.signedOutPrompt"),
            })}
            {member && query.payError === "unknown" && <Notice icon="alert">{t("supperClub.retryNotice")}</Notice>}
            {member && (await paymentSection({ t, product, member, choices, query, out: null, discountPercent }))}
          </>
        )}
      </Card>
    ),
  });
}
