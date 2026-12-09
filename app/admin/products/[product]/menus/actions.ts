"use server";

// New menu's and Edit menu's server actions (issue 140). Each calls `requireAdmin` first, checks the form against the
// dish kinds and the product's meals, and writes under `withActor` so the audit trigger names the admin. A failed check
// returns the state `useActionState` hands the form, with everything as typed and the errors, and writes nothing: the
// draft is not kept in a cookie. Issue 321: a dish for each kind and a swap for each meal after the first.
import { redirect } from "next/navigation";
import { checkMenu, mealRoles, type MenuErrors, type MenuInput } from "@core/menus.js";
import type { ProductWithOptions } from "@core/products.js";
import { requireAdminProduct } from "../../../admin-product";
import { adminProductPath } from "../../../../paths";
import { getRepository } from "../../../../services";
import { requireAdmin } from "../../../../session";
import { dishField, MENU_NAME_FIELD, MENU_SAVED_PARAM, swapField, type MenuFormState } from "./shared";

/** A form value exactly as posted: neither trimmed nor with its line breaks changed; "" when not posted. */
const posted = (formData: FormData, field: string): string => {
  const value = formData.get(field);
  return typeof value === "string" ? value : "";
};

const hasErrors = (errors: MenuErrors): boolean =>
  errors.name !== undefined || errors.menu !== undefined || Object.keys(errors.dishes).length > 0 || Object.keys(errors.swaps).length > 0;

/**
 * What the form posted, checked against the dish kinds and the product's meals: the state to hand back when something is
 * at fault, or the input to store, cleaned: trimmed, a blank dish or swap left out. A swap is read only for a meal after
 * the first, so none is saved against any other option.
 */
async function readForm(product: ProductWithOptions, formData: FormData): Promise<{ state: MenuFormState } | { input: MenuInput }> {
  const { first, later } = mealRoles(product);
  const kinds = await getRepository().listDishKinds();
  const name = posted(formData, MENU_NAME_FIELD);
  const typed = kinds.map((kind) => ({
    kindId: kind.id,
    name: posted(formData, dishField(kind.id)),
    swaps: Object.fromEntries(later.map((meal) => [meal.id, posted(formData, swapField(kind.id, meal.id))])),
  }));
  const errors = checkMenu({ name, dishes: typed }, kinds, first ? [first, ...later] : []);
  if (hasErrors(errors)) {
    return {
      state: {
        name,
        dishes: Object.fromEntries(typed.map((dish) => [dish.kindId, dish.name])),
        swaps: Object.fromEntries(typed.map((dish) => [dish.kindId, dish.swaps])),
        errors,
      },
    };
  }
  const dishes = typed
    .filter((dish) => dish.name.trim() !== "")
    .map((dish) => ({
      kindId: dish.kindId,
      name: dish.name.trim(),
      swaps: Object.fromEntries(Object.entries(dish.swaps).flatMap(([optionId, swap]) => (swap.trim() === "" ? [] : [[optionId, swap.trim()]]))),
    }));
  return { input: { name: name.trim(), dishes } };
}

/** The product's list, with the menu just saved named in a notice. */
const savedPath = (productId: string, id: string): string => `${adminProductPath(productId, "menus")}?${new URLSearchParams({ [MENU_SAVED_PARAM]: id })}`;

/** Makes a menu from the form, under the product the form is bound to (issue 291). */
export async function createMenu(productId: string, _state: MenuFormState, formData: FormData): Promise<MenuFormState> {
  const admin = await requireAdmin();
  const form = await readForm(await requireAdminProduct(productId, "menus"), formData);
  if ("state" in form) return form.state;
  const menu = await getRepository().withActor({ member: admin.id }, (scoped) => scoped.createMenu(form.input));
  redirect(savedPath(productId, menu.id));
}

/** Replaces the menu `id`'s name, dishes and swaps. An unknown id goes back to the list with no notice, writing nothing. */
export async function saveMenu(productId: string, id: string, _state: MenuFormState, formData: FormData): Promise<MenuFormState> {
  const admin = await requireAdmin();
  const form = await readForm(await requireAdminProduct(productId, "menus"), formData);
  if ("state" in form) return form.state;
  const menu = await getRepository().withActor({ member: admin.id }, (scoped) => scoped.saveMenu(id, form.input));
  redirect(menu ? savedPath(productId, menu.id) : adminProductPath(productId, "menus"));
}
