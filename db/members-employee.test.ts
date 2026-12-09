// Issue 315, AC1: the `members_employee` migration. The column is checked in a database of this suite's own with every
// migration applied, `<test db>_members_employee_column`; a member from before the migration is checked in
// `<test db>_members_employee`, rebuilt from a temporary directory holding only the migrations before that one, as
// db/member-account.test.ts does. That a member made afterwards has the mark off, and that both adapters return it, is
// the repository contract's (src/adapters/repository-contract.ts). Without a reachable Postgres they skip locally and fail
// in CI (DEC-014).
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../src/adapters/pg-connect.js";
import { ensureTestDatabase, migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "../src/adapters/test-database.js";
import { migrate, MIGRATIONS_DIR } from "./migrate.js";
import { rebuildDatabase } from "./rebuild.js";

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC1 (issue 315) — the column${skipped}`, () => {
  let pool: ReturnType<typeof createPool>;

  beforeAll(async () => {
    pool = createPool(await migrateTestDatabase(TEST_DATABASE_URL, "members_employee_column"));
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("AC1: members.employee is a boolean, not null", async () => {
    const { rows } = await pool.query(
      `select data_type, is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'members' and column_name = 'employee'`,
    );
    expect(rows).toEqual([{ data_type: "boolean", is_nullable: "NO" }]);
  });
});

describe.skipIf(!up)(`AC1 (issue 315) — members from before the migration${skipped}`, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "haul-members-employee-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("AC1: a member who existed before it has the mark off", async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql")).sort();
    const at = files.findIndex((file) => file.endsWith("_members_employee.sql"));
    expect(at, "no db/migrations/<timestamp>_members_employee.sql").toBeGreaterThanOrEqual(0);

    for (const file of files.slice(0, at)) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    const url = await ensureTestDatabase(TEST_DATABASE_URL, "members_employee");
    await rebuildDatabase(url, dir);

    const pool = createPool(url);
    try {
      await pool.query("insert into members (email) values ('old@example.com'), ('older@example.com')");

      const file = files[at] ?? "";
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
      await migrate(url, dir);

      const { rows } = await pool.query("select email, employee from members");
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          { email: "old@example.com", employee: false },
          { email: "older@example.com", employee: false },
        ]),
      );
    } finally {
      await pool.end();
    }
  }, 20_000); // As db/member-account.test.ts: a rebuild beside other suites' rebuilds has taken over 5 seconds (issue 94).
});
