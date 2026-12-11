import { LegalPage } from "../legal-page";
import { getTranslator } from "../language";
import { titled } from "../page-title";

export const generateMetadata = titled("help.title");

/** `/help`: the Help page, open to everyone. Laid out as Terms is, with no date: it is not a legal document. */
export default async function Help() {
  const t = await getTranslator();
  return await LegalPage({ title: t("help.title"), text: t("help.text") });
}
