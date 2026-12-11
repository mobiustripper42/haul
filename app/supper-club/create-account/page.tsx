import { Card } from "../../../components/ui/card";
import { RETURN_PARAM } from "../../current-path";
import { AccountForm } from "../../create-account/account-form";
import { BackToChoices, JoinPage } from "../join-page";
import { requestPaneAccountCode } from "../actions";
import { PANE_SIGN_IN_PAGES } from "../paths";
import { titled } from "../../page-title";

export const generateMetadata = titled("createAccount.title");

/** Create Account in the Supper Club page's right pane: `/create-account` with its failures kept in the pane. */
export default async function PaneCreateAccount({
  searchParams,
}: {
  searchParams: Promise<{ limited?: string; error?: string; [RETURN_PARAM]?: string }>;
}) {
  const { limited, error, [RETURN_PARAM]: returnTo } = await searchParams;
  return await JoinPage({
    pane: "create-account",
    children: (
      <Card width="pane">
        {await AccountForm({
          action: requestPaneAccountCode,
          limited,
          error,
          signInHref: PANE_SIGN_IN_PAGES.start,
          returnTo,
          back: await BackToChoices(),
        })}
      </Card>
    ),
  });
}
