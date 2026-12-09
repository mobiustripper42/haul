// Issue 315, AC11: the Employee badge, `EmployeeBadge`, the one home of the badge that both lists and both pages draw.
// Who counts as an employee is isEmployee's (src/members.test.ts), so one person it accepts and one it refuses go through
// here; where each list and page places the badge is their own tests'.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../../components/ui/badge";
import { findAll } from "../screen-test-helpers";
import { EmployeeBadge } from "./employee-badge";

const LABEL = "Staff";

describe("AC11 (issue 315) — EmployeeBadge", () => {
  it("AC11: for a marked member it is a Badge of kind employee holding the label", () => {
    const badges = findAll(EmployeeBadge({ person: { employee: true, role: "member" }, label: LABEL }), Badge);
    expect(badges.map((badge) => ({ kind: badge.props.kind, children: badge.props.children }))).toEqual([{ kind: "employee", children: LABEL }]);
  });

  it("AC11: for an unmarked member it is nothing", () => {
    expect(renderToStaticMarkup(createElement(EmployeeBadge, { person: { employee: false, role: "member" }, label: LABEL }))).toBe("");
  });
});
