// Issue 140: the words New menu and Edit menu give `MenuForm`, translated once for both pages.
import type { Translator } from "@core/i18n.js";
import type { MenuFormText } from "./menu-form";

/**
 * `MenuForm`'s words in the request's language; `dishesIntro`, `dishNumber`, `swapLabel`, `swapHelp` and `errors.swapNoDish`
 * keep their fill-ins, which `MenuForm` fills.
 */
export const menuFormText = (t: Translator): MenuFormText => ({
  name: t("admin.menu.name"),
  nameHelp: t("admin.menu.nameHelp"),
  dishesIntro: t("admin.menu.dishesIntro", { first: "{first}", other: "{other}" }),
  dishNumber: t("admin.menu.dishNumber", { n: "{n}", count: "{count}" }),
  swapLabel: t("admin.menu.swapLabel", { meal: "{meal}" }),
  swapHelp: t("admin.menu.swapHelp", { meal: "{meal}" }),
  save: t("admin.menu.save"),
  errors: {
    nameRequired: t("admin.menu.nameRequired"),
    nameTooLong: t("admin.menu.nameTooLong"),
    noDishes: t("admin.menu.noDishes"),
    dishTooLong: t("admin.menu.dishTooLong"),
    swapNoDish: t("admin.menu.swapNoDish", { first: "{first}" }),
  },
});
