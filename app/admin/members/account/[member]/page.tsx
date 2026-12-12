import { notFound } from "next/navigation";
import { subscriberName } from "@core/member-list.js";
import { Badge } from "../../../../../components/ui/badge";
import { Button } from "../../../../../components/ui/button";
import { Heading } from "../../../../../components/ui/heading";
import { Shell } from "../../../../../components/ui/shell";
import { getTranslator } from "../../../../language";
import { titled } from "../../../../page-title";
import { ADMIN_PATH } from "../../../../paths";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { SiteHeader } from "../../../../site-header";
import { PersonBadge } from "../../../person-badge";
import { EmployeeMark } from "../../../employee-mark";

export const generateMetadata = titled("admin.members.title");

/**
 * An admin's page for any member, a subscriber or not (issue 315): their name, whether their email is confirmed, and the
 * Employee card. It answers for a member who holds a subscription too, so a person who subscribes while the page is open
 * does not turn into Not Found. An id that is no member is Next's not-found page.
 */
export default async function AdminAccount({ params }: { params: Promise<{ member: string }> }) {
  await requireAdmin();
  const { member: memberId } = await params;
  const member = await getRepository().findMemberById(memberId);
  if (!member) notFound();
  const t = await getTranslator();

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-members" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex">
            <Button kind="quiet" href={ADMIN_PATH} back flush>
              {t("admin.member.back")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Heading>{subscriberName(member)}</Heading>
            {member.emailConfirmedAt === null && <Badge kind="unconfirmed">{t("admin.members.notConfirmed")}</Badge>}
            <PersonBadge person={member} words={{ admin: t("admin.member.adminBadge"), employee: t("admin.member.employeeBadge") }} />
          </div>
          <EmployeeMark t={t} memberId={member.id} employee={member.employee} role={member.role} />
        </div>
      </Shell>
    </>
  );
}
