import { describe, expect, it } from "vitest";
import { isEmployee, memberDisplayName, normalizeEmail, personBadge } from "./members.js";

describe("AC7 — normalizeEmail", () => {
  it.each([
    ["  Ada@Example.COM ", "ada@example.com"],
    ["\tBOB@EXAMPLE.ORG\n", "bob@example.org"],
    ["ada@example.com", "ada@example.com"],
  ])("AC7: normalizes %j to %j (trim, lowercase)", (input, expected) => {
    expect(normalizeEmail(input)).toBe(expected);
  });
});

// Issue 101, AC9: the name step 3 of the Supper Club reads, "First Last". `memberDisplayName` is the one home
// of the rule; app/supper-club/page.test.ts carries a named and a nameless member through it.
describe("AC9 (issue 101) — memberDisplayName", () => {
  it.each([
    ["first and last", "Paula Paid", { firstName: "Paula", lastName: "Paid" }],
    ["first only", "Paula", { firstName: "Paula", lastName: null }],
    ["last only", "Paid", { firstName: null, lastName: "Paid" }],
  ])("AC9: with %s it is %j", (_what, name, member) => {
    expect(memberDisplayName(member)).toBe(name);
  });

  it("AC9: with neither it is null", () => {
    expect(memberDisplayName({ firstName: null, lastName: null })).toBeNull();
  });
});

// Issue 315, AC10: "is this person an employee" is one rule, and `isEmployee` is its one home. The badge, the card and
// the lists each carry one accepted and one rejected case through it; the edge cases are here.
describe("AC10 (issue 315) — isEmployee", () => {
  it.each([
    ["a marked member", { employee: true, role: "member" as const }],
    ["an unmarked admin", { employee: false, role: "admin" as const }],
    ["an admin with no mark read", { role: "admin" as const }],
  ])("AC10: %s is an employee", (_who, person) => {
    expect(isEmployee(person)).toBe(true);
  });

  it.each([
    ["an unmarked member", { employee: false, role: "member" as const }],
    ["a member with no mark read", { role: "member" as const }],
  ])("AC10: %s is not an employee", (_who, person) => {
    expect(isEmployee(person)).toBe(false);
  });
});

// Issue 375, AC2: which badge a person carries is one rule, and `personBadge` is its one home: an admin is Admin, marked or
// not, in place of Employee; a marked member is Employee; anyone else carries none. PersonBadge (app/admin/person-badge.test.ts)
// maps each answer to its Badge, and the five places that draw it hand it the person.
describe("AC2 (issue 375) — personBadge", () => {
  it.each([
    ["an unmarked admin", { employee: false, role: "admin" as const }],
    ["a marked admin", { employee: true, role: "admin" as const }],
    ["an admin with no mark read", { role: "admin" as const }],
  ])("AC2: %s gets admin", (_who, person) => {
    expect(personBadge(person)).toBe("admin");
  });

  it("AC2: a marked member gets employee", () => {
    expect(personBadge({ employee: true, role: "member" })).toBe("employee");
  });

  it.each([
    ["an unmarked member", { employee: false, role: "member" as const }],
    ["a member with no mark read", { role: "member" as const }],
  ])("AC2: %s gets none", (_who, person) => {
    expect(personBadge(person)).toBeNull();
  });
});
