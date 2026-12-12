import { activeSubscribers, groupByMember, OPENING_SORT, SEPARATOR, sizeCounts, sortMembers } from "@core/member-list.js";
import { isPrepaid } from "@core/products.js";
import { adminMembersCsvPath } from "@core/admin-paths.js";
import { Button } from "../../../../../components/ui/button";
import { Card } from "../../../../../components/ui/card";
import { Heading } from "../../../../../components/ui/heading";
import { Hint } from "../../../../../components/ui/hint";
import { Shell } from "../../../../../components/ui/shell";
import { getLanguage, getTranslator } from "../../../../language";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { SiteHeader } from "../../../../site-header";
import { MembersList } from "./members-list";
import { NeverSubscribedList } from "./never-subscribed-list";
import { titled } from "../../../../page-title";
import { ShareHoldersList } from "./share-holders-list";
import { requireAdminProduct } from "../../../admin-product";

export const generateMetadata = titled("admin.nav.members");

/**
 * A product's members: who holds an active or cancelled subscription, with search and sorting in the browser and a link
 * to the spreadsheet. The count is the held spots, so it matches what closes signup and can run above the rows
 * while a signup is mid-payment. A season's page (issue 292) lists its active share holders only, and its count line adds how
 * many of each size; the header, the heading row, the download and the empty card are the one set, with the season's words.
 */
export default async function Admin({ params }: { params: Promise<{ product: string }> }) {
  await requireAdmin();
  const product = await requireAdminProduct((await params).product, "members");
  const [t, language] = await Promise.all([getTranslator(), getLanguage()]);
  const season = isPrepaid(product);
  const repo = getRepository();
  const [held, subscribers, unsubscribed] = await Promise.all([
    repo.countHeldSpots(product.id),
    repo.listSubscribers(product.id),
    season ? [] : repo.listUnsubscribedMembers(product.id),
  ]);
  const holders = season ? groupByMember(activeSubscribers(subscribers)) : [];
  const sizeLine = sizeCounts(
    product,
    holders.map((holder) => holder.current),
  )
    .map((size) => t("admin.members.sizeCount", { n: size.count, size: size.name }))
    .join(", ");
  const empty = season ? holders.length === 0 : subscribers.length === 0;

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-members", product })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Heading>{season ? t("admin.members.seasonTitle", { name: product.name }) : t("admin.members.title")}</Heading>
              <Hint>
                {season
                  ? `${t("admin.products.sold", { n: held, cap: product.cap })}${sizeLine === "" ? "" : `${SEPARATOR}${sizeLine}`}`
                  : t("admin.members.taken", { n: held, cap: product.cap })}
              </Hint>
            </div>
            <Button kind="secondary" href={adminMembersCsvPath(product.id)} download>
              {t("admin.members.download")}
            </Button>
          </div>
          <Card width="fill">
            {empty ? (
              <>
                <Heading level={2}>{t(season ? "admin.members.seasonEmptyTitle" : "admin.members.emptyTitle")}</Heading>
                <p className="text-ink-muted">{t(season ? "admin.members.seasonEmptyBody" : "admin.members.emptyBody")}</p>
              </>
            ) : season ? (
              <ShareHoldersList
                rows={sortMembers(holders, OPENING_SORT)}
                language={language}
                productId={product.id}
                text={{
                  search: t("admin.members.search"),
                  searchPlaceholder: t("admin.members.searchPlaceholder"),
                  noMatch: t("admin.members.noMatch", { q: "{q}" }),
                  columns: {
                    name: t("admin.members.name"),
                    email: t("admin.members.email"),
                    phone: t("admin.members.phone"),
                    share: t("admin.members.share"),
                    bought: t("admin.members.bought"),
                  },
                  sortBy: t("admin.members.sortBy"),
                  boughtLine: t("admin.members.boughtLine", { size: "{size}", date: "{date}" }),
                  paid: t("account.marker.paid"),
                }}
              />
            ) : (
              <MembersList
                rows={sortMembers(groupByMember(subscribers), OPENING_SORT)}
                language={language}
                productId={product.id}
                text={{
                  search: t("admin.members.search"),
                  searchPlaceholder: t("admin.members.searchPlaceholder"),
                  noMatch: t("admin.members.noMatch", { q: "{q}" }),
                  columns: {
                    name: t("admin.members.name"),
                    email: t("admin.members.email"),
                    phone: t("admin.members.phone"),
                    meal: t("admin.members.meal"),
                    joined: t("admin.members.joined"),
                    status: t("admin.members.status"),
                  },
                  status: { active: t("account.active"), cancelled: t("account.cancelled") },
                  refundOwed: t("admin.members.refundOwed"),
                  cardDeclined: t("admin.members.cardDeclined"),
                  sortBy: t("admin.members.sortBy"),
                  sortLabels: {
                    name: t("admin.members.name"),
                    joined: t("admin.members.joined"),
                    meal: t("admin.members.meal"),
                    status: t("admin.members.status"),
                  },
                  joinedLine: t("admin.members.joinedLine", { meal: "{meal}", date: "{date}" }),
                  past: t("admin.members.past"),
                  earlier: t("admin.members.earlier", { n: "{n}" }),
                  employee: t("admin.member.employeeBadge"),
                  admin: t("admin.member.adminBadge"),
                  comp: t("admin.members.compBadge"),
                }}
              />
            )}
          </Card>
          {!season && (
            <NeverSubscribedList
              rows={unsubscribed}
              language={language}
              text={{
                title: t("admin.members.neverTitle"),
                intro: t("admin.members.neverIntro"),
                empty: t("admin.members.neverEmpty"),
                columns: {
                  name: t("admin.members.name"),
                  email: t("admin.members.email"),
                  phone: t("admin.members.phone"),
                  accountMade: t("admin.members.accountMade"),
                },
                notConfirmed: t("admin.members.notConfirmed"),
                accountMadeLine: t("admin.members.accountMadeLine", { date: "{date}" }),
                employee: t("admin.member.employeeBadge"),
                admin: t("admin.member.adminBadge"),
              }}
            />
          )}
        </div>
      </Shell>
    </>
  );
}
