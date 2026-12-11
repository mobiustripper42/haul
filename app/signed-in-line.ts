import type { Translator } from "@core/i18n.js";
import { memberDisplayName, type Member } from "@core/members.js";

/** The account step's line: who is signed in, by name where the member has one. */
export function signedInText(t: Translator, member: Member): string {
  const name = memberDisplayName(member);
  return name === null
    ? t("supperClub.signedInAs", { email: member.email })
    : t("supperClub.signedInAsNamed", { name, email: member.email });
}
