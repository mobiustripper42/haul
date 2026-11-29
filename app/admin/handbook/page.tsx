import { getTranslator } from "../../language";
import { LegalPage } from "../../legal-page";
import { titled } from "../../page-title";
import { requireAdmin } from "../../session";

export const generateMetadata = titled("admin.handbook.title");

/** `/admin/handbook`: the admin's handbook (issue 147), the Terms layout over catalog text, with the Handbook link marked. */
export default async function AdminHandbook() {
  await requireAdmin();
  const t = await getTranslator();
  return await LegalPage({ title: t("admin.handbook.title"), text: t("admin.handbook.text"), current: "admin-handbook" });
}
