// Issue 54, AC24: env.example names the two Square sandbox variables, each empty, each under its own
// comment saying `npm run test:square` reads it and the app never does.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lines = readFileSync(new URL("./env.example", import.meta.url), "utf8").split(/\r?\n/);

describe("AC24 (issue 54) — env.example names the Square sandbox variables", () => {
  it.each(["SQUARE_SANDBOX_ACCESS_TOKEN", "SQUARE_SANDBOX_LOCATION_ID"])(
    "AC24: %s= appears once, empty, under its own comment naming npm run test:square and never read by the app",
    (name) => {
      const at = lines.flatMap((line, index) => (line.startsWith(`${name}=`) ? [index] : []));
      expect(at).toHaveLength(1);
      const index = at[0] ?? -1;
      expect(lines[index]?.trimEnd()).toBe(`${name}=`);
      const comment = lines[index - 1] ?? "";
      expect(comment.startsWith("#")).toBe(true);
      expect(comment).toContain("npm run test:square");
      expect(comment).toContain("never read by the app");
    },
  );
});

describe("AC16 (issue 57) — env.example names the farm's contact email", () => {
  it("AC16: FARM_CONTACT_EMAIL= appears once, empty, under a comment", () => {
    const at = lines.flatMap((line, index) => (line.startsWith("FARM_CONTACT_EMAIL=") ? [index] : []));
    expect(at).toHaveLength(1);
    const index = at[0] ?? -1;
    expect(lines[index]?.trimEnd()).toBe("FARM_CONTACT_EMAIL=");
    expect(lines[index - 1]?.startsWith("#")).toBe(true);
  });
});

describe("AC5 (issue 300) — env.example names the reply-to address", () => {
  it("AC5: EMAIL_REPLY_TO= appears once, empty, under a comment", () => {
    const at = lines.flatMap((line, index) => (line.startsWith("EMAIL_REPLY_TO=") ? [index] : []));
    expect(at).toHaveLength(1);
    const index = at[0] ?? -1;
    expect(lines[index]?.trimEnd()).toBe("EMAIL_REPLY_TO=");
    expect(lines[index - 1]?.startsWith("#")).toBe(true);
  });
});

describe("AC1 (issue 56) — env.example names what the app reads for Square", () => {
  it.each(["SQUARE_ENVIRONMENT", "SQUARE_ACCESS_TOKEN", "SQUARE_LOCATION_ID", "NEXT_PUBLIC_SQUARE_APPLICATION_ID", "NEXT_PUBLIC_SQUARE_LOCATION_ID"])(
    "AC1: %s= appears once, empty, under a comment",
    (name) => {
      const at = lines.flatMap((line, index) => (line.startsWith(`${name}=`) ? [index] : []));
      expect(at).toHaveLength(1);
      const index = at[0] ?? -1;
      expect(lines[index]?.trimEnd()).toBe(`${name}=`);
      expect(lines[index - 1]?.startsWith("#")).toBe(true);
    },
  );
});
