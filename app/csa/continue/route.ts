import { notFound } from "next/navigation";
import { continueToAccount } from "../../continue-to-account";
import { CREATE_ACCOUNT_PAGES, SIGN_IN_PAGES } from "../../paths";
import { CSA_PATH } from "../paths";
import { findSeason } from "../season";

/**
 * The buy card's form target, signed out: `continueToAccount` keeps the pick as `/csa?...` and sends the visitor to the full
 * Create Account or sign-in page (issue 285). With no season to show it is Not Found, as the page is.
 */
export async function GET(request: Request): Promise<Response> {
  const season = await findSeason();
  if (!season) notFound();
  return continueToAccount(request, season, CSA_PATH, { createAccount: CREATE_ACCOUNT_PAGES.start, signIn: SIGN_IN_PAGES.start });
}
