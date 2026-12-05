// Issue 177: Vercel's scheduler fires the charge run hourly and the menu run twice a day (DEC-003).
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const path = new URL("../vercel.json", import.meta.url);
const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
const crons = config.crons ?? [];
const schedulesFor = (route) => crons.filter((c) => c.path === route).map((c) => c.schedule);

describe("issue 177 — the host's scheduler", () => {
  it("vercel.json exists at the repo root", () => {
    expect(existsSync(path)).toBe(true);
  });

  it("fires the charge run hourly, so a pending charge is settled within the hour", () => {
    expect(schedulesFor("/api/charge-run")).toEqual(["0 * * * *"]);
  });

  // The 14:00 firing sends nothing after a 13:00 send: src/menu-run.test.ts, "AC4: a second firing over the stamped week sends nothing".
  it("fires the menu run at 13:00 and 14:00 UTC", () => {
    expect(schedulesFor("/api/menu-run")).toEqual(["0 13,14 * * *"]);
  });

  it("every cron path is a route that exists in app/", () => {
    expect(crons.length).toBeGreaterThan(0);
    for (const { path: route } of crons) {
      expect(existsSync(new URL(`../app${route}/route.ts`, import.meta.url)), route).toBe(true);
    }
  });

  it("every schedule is a five-field cron expression", () => {
    for (const { schedule } of crons) expect(schedule.split(" ")).toHaveLength(5);
  });
});
