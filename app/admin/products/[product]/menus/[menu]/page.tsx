import { notFound } from "next/navigation";
import { mealRoles } from "@core/menus.js";
import { Button } from "../../../../../../components/ui/button";
import { Heading } from "../../../../../../components/ui/heading";
import { Shell } from "../../../../../../components/ui/shell";
import { getLanguage, getTranslator } from "../../../../../language";
import { titled } from "../../../../../page-title";
import { requireAdminProduct } from "../../../../admin-product";
import { adminProductPath } from "../../../../../paths";
import { getRepository } from "../../../../../services";
import { requireAdmin } from "../../../../../session";
import { SiteHeader } from "../../../../../site-header";
import { loadCalendar } from "../../weeks/calendar";
import { saveMenu } from "../actions";
import { assignedLine } from "../assigned";
import { menuFormText } from "../form-text";
import { MenuForm } from "../menu-form";
import { menuFormState } from "../shared";

export const generateMetadata = titled("admin.menu.editTitle");

/**
 * Edit menu (issue 140): the menu's name, a dish for each kind with a swap for each later meal, and the upcoming weeks it is on. Duplicate is
 * on the list only. An id the library does not hold, or one that is not a UUID, is Next's not-found page.
 */
export default async function EditMenu({ params }: { params: Promise<{ product: string; menu: string }> }) {
  await requireAdmin();
  const { product: productId, menu: id } = await params;
  const product = await requireAdminProduct(productId, "menus");
  const repo = getRepository();
  const menu = await repo.findMenu(id);
  if (!menu) notFound();
  const [t, language, calendar, kinds] = await Promise.all([getTranslator(), getLanguage(), loadCalendar(repo, new Date(), product), repo.listDishKinds()]);
  const { first, later } = mealRoles(product);

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-menus", product })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex">
            <Button kind="quiet" href={adminProductPath(product.id, "menus")} back flush>
              {t("admin.menu.back")}
            </Button>
          </div>
          <Heading>{t("admin.menu.editTitle")}</Heading>
          {first && (
            <MenuForm
              action={saveMenu.bind(null, product.id, menu.id)}
              state={menuFormState(menu)}
              kinds={kinds}
              meals={{ first, later }}
              text={menuFormText(t)}
              assigned={assignedLine(menu.id, calendar, t, language)}
            />
          )}
        </div>
      </Shell>
    </>
  );
}
