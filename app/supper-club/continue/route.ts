import { requireSupperClub } from "@core/products.js";
import { continueToAccount } from "../../continue-to-account";
import { getRepository } from "../../services";
import { PANE_CREATE_PAGES, PANE_SIGN_IN_PAGES, SUPPER_CLUB_PATH } from "../paths";

/**
 * The Supper Club form's target: `continueToAccount` keeps the choices as the path to come back to, then sends the visitor to
 * the Create Account pane for `next=create-account`, and to the sign-in pane otherwise.
 */
export async function GET(request: Request): Promise<Response> {
  const product = await requireSupperClub(getRepository());
  return continueToAccount(request, product, SUPPER_CLUB_PATH, { createAccount: PANE_CREATE_PAGES.start, signIn: PANE_SIGN_IN_PAGES.start });
}
