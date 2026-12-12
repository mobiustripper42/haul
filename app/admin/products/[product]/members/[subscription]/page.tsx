import { notFound } from "next/navigation";
import { memberDisplayName } from "@core/members.js";
import { formatPickupDate, formatShortDate, listedWeekTitle } from "@core/pickup-week.js";
import { activeSubscribers, mealLabel, subscriberName } from "@core/member-list.js";
import { formatUsdWhole } from "@core/money.js";
import { formatPhone } from "@core/phone.js";
import { isPrepaid } from "@core/products.js";
import { Badge } from "../../../../../../components/ui/badge";
import { Button } from "../../../../../../components/ui/button";
import { ButtonRow } from "../../../../../../components/ui/button-row";
import { Card } from "../../../../../../components/ui/card";
import { DetailList } from "../../../../../../components/ui/detail-list";
import { Eyebrow } from "../../../../../../components/ui/eyebrow";
import { Heading } from "../../../../../../components/ui/heading";
import { Hint } from "../../../../../../components/ui/hint";
import { Shell } from "../../../../../../components/ui/shell";
import { MARKER_BADGES } from "../../../../../account/week-markers";
import { requireAdminProduct } from "../../../../admin-product";
import { loadLastPickup } from "../../../../../account/weeks/rows";
import { getLanguage, getTranslator } from "../../../../../language";
import { titled } from "../../../../../page-title";
import { ADMIN_MEMBER_CANCEL_OPEN, adminMemberPath, adminProductPath } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { SiteHeader } from "../../../../../site-header";
import { SUBSCRIPTION_BADGES, SubscriptionStatus } from "../../../../../subscription-badges";
import { PersonBadge } from "../../../../person-badge";
import { EmployeeMark } from "../../../../employee-mark";
import { cancelForMember } from "./actions";

export const generateMetadata = titled("admin.nav.members");

/**
 * An admin's page for one subscription (issue 139), cut down to what a cancel needs: the member's name, its status
 * badge, and the Cancel button. With `?cancel=1` and an active subscription, the confirm card opens above it, naming the
 * last pickup and any week credit to refund by hand (DEC-005); a cancelled subscription shows no button. The row is found
 * in the product's members list, so an id that is not there (unknown, pending, another product's) is Next's not-found page.
 * A season's holder (issue 292) is an active subscription of the season only, with a card of their share (what they paid, their
 * first pickup, their contact details) and no cancel: `?cancel=1` changes nothing. Both are read from `findSignupConfirmation`,
 * the lookup the member's own share card reads.
 */
export default async function AdminMember({
  params,
  searchParams,
}: {
  params: Promise<{ product: string; subscription: string }>;
  searchParams?: Promise<{ cancel?: string }>;
}) {
  await requireAdmin();
  const [{ product: productId, subscription }, query] = await Promise.all([params, searchParams]);
  const product = await requireAdminProduct(productId, "members");
  const repo = getRepository();
  const season = isPrepaid(product);
  const listed = await repo.listSubscribers(product.id);
  const row = (season ? activeSubscribers(listed) : listed).find((subscriber) => subscriber.subscriptionId === subscription);
  if (!row) notFound();
  const confirmation = season ? await repo.findSignupConfirmation(row.memberId, product.id) : null;
  if (season && !confirmation) notFound();
  const [t, language] = await Promise.all([getTranslator(), getLanguage()]);
  const active = row.status === "active";
  const confirming = !season && active && query?.cancel === ADMIN_MEMBER_CANCEL_OPEN;
  // The confirm reads the member's weeks only when it is open: the last pickup still to come, and the week credits to refund.
  const [last, ledger] = confirming
    ? await Promise.all([loadLastPickup(product, subscription, new Date()), repo.listMemberWeeks(subscription)])
    : [null, null];
  const stillToCome = last !== null && !last.passed ? last.week : null;

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-members", product })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex">
            <Button kind="quiet" href={adminProductPath(product.id, "members")} back flush>
              {t("admin.member.back")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Heading>{subscriberName(row)}</Heading>
            {season ? (
              <Badge kind={MARKER_BADGES.paid.kind}>{t(MARKER_BADGES.paid.key)}</Badge>
            ) : (
              <SubscriptionStatus
                status={row.status}
                refundOwed={row.refundOwed}
                cardDeclined={row.cardDeclined}
                words={{ status: t(SUBSCRIPTION_BADGES[row.status].key), refundOwed: t("admin.members.refundOwed"), cardDeclined: t("admin.members.cardDeclined") }}
              />
            )}
            {!season && <PersonBadge person={row} words={{ admin: t("admin.member.adminBadge"), employee: t("admin.member.employeeBadge") }} />}
          </div>
          {season && confirmation && (
            <Card width="reading">
              <Eyebrow tone="teal" uppercase>
                {product.name}
              </Eyebrow>
              <DetailList
                items={[
                  { label: t("admin.members.share"), value: mealLabel(row.options) },
                  { label: t("admin.members.bought"), value: formatShortDate(row.joinedDate, language) },
                  { label: t("admin.member.paid"), value: t("admin.member.paidInFull", { price: formatUsdWhole(confirmation.firstChargeCents) }) },
                  { label: t("admin.member.firstPickup"), value: formatPickupDate(confirmation.firstDay, language, "long") },
                  { label: t("admin.members.email"), value: row.email },
                  { label: t("admin.members.phone"), value: formatPhone(row.phone) },
                ]}
              />
              <Hint rule>{t("admin.member.noCancel")}</Hint>
            </Card>
          )}
          {confirming && (
            <Card width="fill">
              <Heading level={2}>{t("admin.member.cancelTitle", { name: memberDisplayName(row) ?? row.email })}</Heading>
              <p>
                {stillToCome && `${t("admin.member.lastPickup", { week: listedWeekTitle(t, stillToCome, language) })} `}
                {t("admin.member.nothingMore")}
              </p>
              {ledger !== null && ledger.weekCredits.length > 0 && <p>{t("admin.member.credit")}</p>}
              <form action={cancelForMember.bind(null, product.id)}>
                <input type="hidden" name="subscription" value={subscription} />
                <ButtonRow>
                  <Button kind="primary" type="submit">
                    {t("admin.member.confirm")}
                  </Button>
                  <Button kind="secondary" href={adminMemberPath(product.id, subscription)}>
                    {t("admin.member.keep")}
                  </Button>
                </ButtonRow>
              </form>
            </Card>
          )}
          {!season && <EmployeeMark t={t} memberId={row.memberId} employee={row.employee} role={row.role} productId={product.id} subscriptionId={subscription} />}
          {!season && active && !confirming && (
            <div className="flex">
              <Button kind="secondary" href={`${adminMemberPath(product.id, subscription)}?cancel=${ADMIN_MEMBER_CANCEL_OPEN}`}>
                {t("admin.member.cancelFor")}
              </Button>
            </div>
          )}
        </div>
      </Shell>
    </>
  );
}
