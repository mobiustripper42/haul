import type { ReactNode } from "react";
import { isEmployee, type Role } from "@core/members.js";
import { Badge } from "../../components/ui/badge";

/**
 * Issue 315: the Employee badge, holding `label`, for a person who counts as an employee (`isEmployee`); nothing otherwise.
 * The one home of the badge: both lists and both pages draw it. No server action lives here, because `MembersList` is a
 * client component.
 */
export function EmployeeBadge({ person, label }: { person: { employee?: boolean; role: Role }; label: string }): ReactNode {
  return isEmployee(person) ? <Badge kind="employee">{label}</Badge> : null;
}
