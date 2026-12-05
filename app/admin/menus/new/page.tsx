import { mealRoles } from "@core/menus.js";
import { requireSupperClub } from "@core/products.js";
import { Button } from "../../../../components/ui/button";
import { Heading } from "../../../../components/ui/heading";
import { Shell } from "../../../../components/ui/shell";
import { getTranslator } from "../../../language";
import { titled } from "../../../page-title";
import { ADMIN_MENUS_PATH } from "../../../paths";
import { getRepository } from "../../../services";
import { requireAdmin } from "../../../session";
import { SiteHeader } from "../../../site-header";
import { createMenu } from "../actions";
import { menuFormText } from "../form-text";
import { MenuForm } from "../menu-form";
import { MENU_FROM_PARAM, menuFormState, type MenuFormState } from "../shared";

export const generateMetadata = titled("admin.menu.newTitle");

type Query = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/**
 * New menu (issue 140): an empty form with a block for each kind of dish. With `?from=<menu id>`, Duplicate's link, it
 * opens holding that menu's name with " (copy)" added, in the admin's language, and every dish and swap; nothing is written
 * until Save, which makes a new menu on no week. An unknown or non-UUID id opens it empty.
 */
export default async function NewMenu({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAdmin();
  const [t, query] = await Promise.all([getTranslator(), searchParams]);
  const repo = getRepository();
  const { first, later } = mealRoles(await requireSupperClub(repo));
  const kinds = await repo.listDishKinds();
  const from = one(query[MENU_FROM_PARAM]);
  const original = from === undefined ? null : await repo.findMenu(from);
  const state: MenuFormState = original
    ? { ...menuFormState(original), name: t("admin.menus.copyName", { name: original.name }) }
    : { name: "", dishes: {}, swaps: {}, errors: null };

  return (
    <>
      {await SiteHeader({ account: "none", current: "admin-menus" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex">
            <Button kind="quiet" href={ADMIN_MENUS_PATH} back flush>
              {t("admin.menu.back")}
            </Button>
          </div>
          <Heading>{t("admin.menu.newTitle")}</Heading>
          {first && <MenuForm action={createMenu} state={state} kinds={kinds} meals={{ first, later }} text={menuFormText(t)} />}
        </div>
      </Shell>
    </>
  );
}
