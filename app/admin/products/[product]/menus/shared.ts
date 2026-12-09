// Issue 140: the menu form's state, field names and the saved notice's parameter, one home for the actions, the
// form and the list. Not a "use server" file.
import type { Menu, MenuErrors } from "@core/menus.js";

/** What was typed, as posted: `dishes` keyed by kind id, `swaps` by kind id and then option id; the errors of the last save, null before one. */
export type MenuFormState = { name: string; dishes: Record<string, string>; swaps: Record<string, Record<string, string>>; errors: MenuErrors | null };

export const MENU_NAME_FIELD = "name";

/** `dish:<kind id>`. */
export const dishField = (kindId: string): string => `dish:${kindId}`;

/** `swap:<kind id>:<option id>`. */
export const swapField = (kindId: string, optionId: string): string => `swap:${kindId}:${optionId}`;

/** The form's state for a saved menu: its name, each dish and each swap, no errors. */
export const menuFormState = (menu: Menu): MenuFormState => ({
  name: menu.name,
  dishes: Object.fromEntries(menu.dishes.map((dish) => [dish.kindId, dish.name])),
  swaps: Object.fromEntries(menu.dishes.map((dish) => [dish.kindId, dish.swaps])),
  errors: null,
});

/** The query parameter a save sends the list, holding the saved menu's id. */
export const MENU_SAVED_PARAM = "saved";

/** The query parameter Duplicate's link sends New menu, holding the id of the menu to copy; its one home is the core's admin paths. */
export { MENU_FROM_PARAM } from "@core/admin-paths.js";
