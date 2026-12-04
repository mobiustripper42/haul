// Issue 315, AC4: the address of any member's admin page is made from their member id. The pages, the list and the
// action that link or redirect there build it with `adminAccountPath`, so its shape is checked here alone.
import { describe, expect, it } from "vitest";
import { adminAccountPath } from "./paths";

describe("AC4 (issue 315) — adminAccountPath", () => {
  it("AC4: a member id gives /admin/members/account/<member id>", () => {
    expect(adminAccountPath("0b6c9f4e-2a51-4c8e-9d3f-5a7e1c2b8d40")).toBe("/admin/members/account/0b6c9f4e-2a51-4c8e-9d3f-5a7e1c2b8d40");
  });

  it("AC4: the id is encoded, so it stays one path segment", () => {
    expect(adminAccountPath("a b/c?d")).toBe("/admin/members/account/a%20b%2Fc%3Fd");
  });
});
