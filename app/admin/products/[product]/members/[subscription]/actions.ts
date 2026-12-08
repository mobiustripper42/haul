"use server";

// An admin's cancel for a member (issue 139): the same repository write as the member's own, run as the admin so the
// audit row names the admin's member id as who acted. It checks no cutoff. A subscription already cancelled, or one
// the form names wrongly, writes nothing, and the admin lands on the member page either way.
import { notFound, redirect } from "next/navigation";
import { isPrepaid } from "@core/products.js";
import { requireAdminProduct } from "../../../../admin-product";
import { adminMemberPath } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { textField } from "../../../../../sign-in/shared";

/**
 * Cancels the subscription the form posts as `subscription`, as the admin, and goes back to its member page under the product the
 * form is bound to (issue 291). It cancels what the form posts, as before; the member page answers 404 when the subscription is not
 * the product's. A season's share has no cancel (issue 292): a prepaid product is not-found before the form is read.
 */
export async function cancelForMember(productId: string, formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const product = await requireAdminProduct(productId, "members");
  if (isPrepaid(product)) notFound();
  const subscriptionId = textField(formData, "subscription");
  const now = new Date();
  await getRepository().withActor({ member: admin.id }, (repo) => repo.cancelSubscription(subscriptionId, now));
  redirect(adminMemberPath(productId, subscriptionId));
}
