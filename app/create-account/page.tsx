import { Card } from "../../components/ui/card";
import { Shell } from "../../components/ui/shell";
import { SIGN_IN_PAGES } from "../paths";
import { RETURN_PARAM } from "../current-path";
import { AccountForm } from "./account-form";
import { requestAccountCode } from "./actions";
import { titled } from "../page-title";

export const generateMetadata = titled("createAccount.title");

export default async function CreateAccount({
  searchParams,
}: {
  searchParams: Promise<{ limited?: string; error?: string; [RETURN_PARAM]?: string }>;
}) {
  const { limited, error, [RETURN_PARAM]: returnTo } = await searchParams;
  return (
    <Shell>
      <Card>{await AccountForm({ action: requestAccountCode, limited, error, signInHref: SIGN_IN_PAGES.start, returnTo })}</Card>
    </Shell>
  );
}
