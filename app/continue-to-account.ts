import { redirect } from "next/navigation";
import { choicesQuery, resolveChoices } from "@core/choices.js";
import type { ProductWithOptions } from "@core/products.js";
import { RETURN_TO_COOKIE } from "./session";
import { setFlowCookie } from "./sign-in/shared";

/**
 * A sales page's GET form target. The form is a plain GET, so the choices arrive as the query: they are resolved against the
 * product (a missing or foreign choice becomes the type's first option) and kept in `RETURN_TO_COOKIE` as the path to come
 * back to, `returnPath` and the choices. `next=create-account` goes to `pages.createAccount`; anything else goes to `pages.signIn`.
 */
export async function continueToAccount(
  request: Request,
  product: ProductWithOptions,
  returnPath: string,
  pages: { createAccount: string; signIn: string },
): Promise<never> {
  const params = new URL(request.url).searchParams;
  const query = Object.fromEntries(product.optionTypes.map((type) => [type.id, params.get(type.id) ?? undefined]));
  await setFlowCookie(RETURN_TO_COOKIE, `${returnPath}?${choicesQuery(resolveChoices(product, query))}`);
  redirect(params.get("next") === "create-account" ? pages.createAccount : pages.signIn);
}
