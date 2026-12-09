// Issue 291: the admin's paths, in the core so the menu run's email (db/menu-run.ts cannot import app/) and its cron route build
// the Weeks link from one home. Each path names its product by id, so nothing is stored (DEC-069).
import type { AdminSection } from "./products.js";

/** The admin's first page: the product list. */
export const ADMIN_PATH = "/admin";

/** The query parameter naming the week the weekly lists show. */
export const WEEK_PARAM = "week";

/** The query parameter Duplicate's link sends New menu, holding the id of the menu to copy. */
export const MENU_FROM_PARAM = "from";

const productRoot = (productId: string): string => `${ADMIN_PATH}/products/${encodeURIComponent(productId)}`;
const weekQuery = (week: string): string => `?${new URLSearchParams({ [WEEK_PARAM]: week })}`;

/** A product's section page. */
export function adminProductPath(productId: string, section: AdminSection): string {
  return `${productRoot(productId)}/${section}`;
}

/** A product's members spreadsheet. */
export function adminMembersCsvPath(productId: string): string {
  return `${productRoot(productId)}/members.csv`;
}

/** The admin's page for one subscription of a product (issue 139). */
export function adminMemberPath(productId: string, subscriptionId: string): string {
  return `${adminProductPath(productId, "members")}/${encodeURIComponent(subscriptionId)}`;
}

/** New menu, under a product. */
export function adminMenuNewPath(productId: string): string {
  return `${adminProductPath(productId, "menus")}/new`;
}

/** Edit menu, under a product. */
export function adminMenuPath(productId: string, menuId: string): string {
  return `${adminProductPath(productId, "menus")}/${encodeURIComponent(menuId)}`;
}

/** New menu filled from the menu given (Duplicate), under a product. */
export function duplicateMenuPath(productId: string, menuId: string): string {
  return `${adminMenuNewPath(productId)}?${new URLSearchParams({ [MENU_FROM_PARAM]: menuId })}`;
}

/** A product's weekly lists for a week (issue 142). */
export function adminListsPath(productId: string, week: string): string {
  return `${adminProductPath(productId, "lists")}${weekQuery(week)}`;
}

/** A product's pick list download for a week. */
export function adminPickListCsvPath(productId: string, week: string): string {
  return `${adminProductPath(productId, "lists")}/pick-list.csv${weekQuery(week)}`;
}

/** A product's skips download for a week. */
export function adminSkipsCsvPath(productId: string, week: string): string {
  return `${adminProductPath(productId, "lists")}/skips.csv${weekQuery(week)}`;
}

/** A product's printable pickup list for a week. */
export function adminPickupPrintPath(productId: string, week: string): string {
  return `${adminProductPath(productId, "lists")}/print${weekQuery(week)}`;
}
