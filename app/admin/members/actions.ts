"use server";

// An admin's employee mark on a member (issue 315): sets or clears it, run as the admin so the audit row names the
// admin's member id as who acted. A post that names no member, or says neither on ("1") nor off ("0"), writes nothing and
// goes to /admin, the product list. The address it returns to is built from the ids posted, never read from the form.
import { redirect } from "next/navigation";
import { ADMIN_PATH, adminAccountPath, adminMemberPath } from "../../paths";
import { getRepository } from "../../services";
import { requireAdmin } from "../../session";
import { textField } from "../../sign-in/shared";

/** Sets the member's employee mark to the posted `employee` ("1" or "0"), as the admin, and goes back to the page it was pressed on. */
export async function setEmployeeMark(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const memberId = textField(formData, "member");
  const productId = textField(formData, "product");
  const subscriptionId = textField(formData, "subscription");
  const employee = textField(formData, "employee");
  if (employee !== "1" && employee !== "0") redirect(ADMIN_PATH);
  const member = await getRepository().withActor({ member: admin.id }, (repo) => repo.setEmployee(memberId, employee === "1"));
  if (!member) redirect(ADMIN_PATH);
  // Issue 385: a subscriber's page names its product, so one posted without its product returns to the account page.
  redirect(subscriptionId === "" || productId === "" ? adminAccountPath(memberId) : adminMemberPath(productId, subscriptionId));
}
