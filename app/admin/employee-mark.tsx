import type { ReactNode } from "react";
import type { Translator } from "@core/i18n.js";
import type { Role } from "@core/members.js";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Heading } from "../../components/ui/heading";
import { setEmployeeMark } from "./members/actions";

/**
 * Issue 315: the Employee card, the same on the account page and the subscriber's page: whether the person is an
 * employee, and one button that flips the mark. An admin counts as an employee with no mark, so the card says so and
 * has no button. `productId` and `subscriptionId`, given, are posted back so the admin returns to the subscriber's page, which
 * names its product in its address (issue 385).
 */
export function EmployeeMark({
  t,
  memberId,
  employee,
  role,
  productId,
  subscriptionId,
}: {
  t: Translator;
  memberId: string;
  employee?: boolean;
  role: Role;
  productId?: string;
  subscriptionId?: string;
}): ReactNode {
  const marked = employee === true;
  return (
    <Card width="fill">
      <Heading level={2}>{t("admin.member.employeeTitle")}</Heading>
      <p>{t(role === "admin" ? "admin.member.employeeAdmin" : marked ? "admin.member.employeeYes" : "admin.member.employeeNo")}</p>
      {role !== "admin" && (
        <form action={setEmployeeMark}>
          <input type="hidden" name="member" value={memberId} />
          <input type="hidden" name="employee" value={marked ? "0" : "1"} />
          {productId !== undefined && <input type="hidden" name="product" value={productId} />}
          {subscriptionId !== undefined && <input type="hidden" name="subscription" value={subscriptionId} />}
          <Button kind="secondary" type="submit">
            {t(marked ? "admin.member.unmarkEmployee" : "admin.member.markEmployee")}
          </Button>
        </form>
      )}
    </Card>
  );
}
