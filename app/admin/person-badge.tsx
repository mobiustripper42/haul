import type { ReactNode } from "react";
import { personBadge, type Role } from "@core/members.js";
import { Badge } from "../../components/ui/badge";

/**
 * Issue 375 (issue 315's Employee badge, renamed): the person badge — Admin for an admin, Employee for a marked member,
 * nothing otherwise. Which one is `personBadge`'s rule. The one home of the badge: both lists and the three pages draw it.
 * No server action lives here, because `MembersList` is a client component.
 */
export function PersonBadge({ person, words }: { person: { employee?: boolean; role: Role }; words: { admin: string; employee: string } }): ReactNode {
  const kind = personBadge(person);
  return kind === null ? null : <Badge kind={kind}>{words[kind]}</Badge>;
}
