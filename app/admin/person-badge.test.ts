// Issue 315, AC11, and issue 375, AC2: the person badge, `PersonBadge`, the one home of the badge that both lists and the
// three pages draw. Which badge a person gets is personBadge's (src/members.test.ts), so one person for each of its answers
// goes through here, and what is read is the Badge each answer becomes: its kind and the word it holds. Where each list
// and page places the badge is their own tests'.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../../components/ui/badge";
import { findAll } from "../screen-test-helpers";
import { PersonBadge } from "./person-badge";

const WORDS = { admin: "Boss", employee: "Staff" };

/** The Badges PersonBadge draws for `person`: each one's kind and what it holds. */
const badgesFor = (person: Parameters<typeof PersonBadge>[0]["person"]) =>
  findAll(PersonBadge({ person, words: WORDS }), Badge).map((badge) => ({ kind: badge.props.kind, children: badge.props.children }));

describe("AC11 (issue 315), AC2 (issue 375) — PersonBadge", () => {
  it("AC2: for an admin it is a Badge of kind admin holding words.admin", () => {
    expect(badgesFor({ employee: false, role: "admin" })).toEqual([{ kind: "admin", children: WORDS.admin }]);
  });

  it("AC11: for a marked member it is a Badge of kind employee holding words.employee", () => {
    expect(badgesFor({ employee: true, role: "member" })).toEqual([{ kind: "employee", children: WORDS.employee }]);
  });

  it("AC11: for an unmarked member it is nothing", () => {
    expect(renderToStaticMarkup(createElement(PersonBadge, { person: { employee: false, role: "member" }, words: WORDS }))).toBe("");
  });
});
