// Issue 315: an admin's employee mark, `setEmployeeMark`, through an InMemoryRepository with `next/headers` faked and
// `redirect` throwing as the real one does, as app/admin/members/[subscription]/actions.test.ts drives cancelForMember.
// What setEmployee writes, and that an unknown id writes nothing, is the repository contract's
// (src/adapters/repository-contract.ts); who counts as an admin is app/session.test.ts's; the address of the account page
// is adminAccountPath's (app/paths.test.ts). These hold what the action does with them: the mark posted, the write as
// the admin, what it refuses, and where the admin lands.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRepository } from "@core/adapters/in-memory-repository.js";
import type { Role } from "@core/members.js";
import { signSession } from "@core/sign-in/session.js";
import { emptyRequest } from "../../next-headers-fake";
import { redirectOf } from "../../screen-test-helpers";
import { setEmployeeMark } from "./actions";

const request = vi.hoisted(() => ({ current: { cookies: {}, headers: {}, sets: [] } as import("../../next-headers-fake").RequestState }));
const services = vi.hoisted(() => ({
  repo: undefined as unknown as import("@core/adapters/in-memory-repository.js").InMemoryRepository,
  secret: "test-session-secret-that-is-long-enough-0123456789",
}));

vi.mock("next/headers", async () => {
  const { fakeNextHeaders } = await import("../../next-headers-fake");
  return {
    cookies: () => fakeNextHeaders(request.current).cookies(),
    headers: () => fakeNextHeaders(request.current).headers(),
  };
});
vi.mock("next/navigation", async () => ({ redirect: (await import("../../screen-test-helpers")).throwingRedirect }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("../../services", () => ({
  getRepository: () => services.repo,
  getEmail: () => {
    throw new Error("setting the employee mark sends no email");
  },
  getSessionSecret: () => services.secret,
}));

const DAY = 24 * 60 * 60_000;
const SUBSCRIPTION = "6f1d2c3b-4a5e-4f60-8b7a-9c0d1e2f3a4b";
const PRODUCT = "3c2b1a09-8f7e-4d6c-9b5a-4e3d2c1b0a98";
const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  request.current = emptyRequest();
  services.repo = new InMemoryRepository();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function signInAs(role: Role): Promise<string> {
  const member = await services.repo.createMember({ email: "lenny@example.com", role });
  request.current.cookies.ocf_session = signSession({ subjectId: member.id, expiresAt: new Date(Date.now() + DAY).toISOString() }, services.secret);
  return member.id;
}

/** Rosa, a member with her details saved; her member id. */
const rosa = async (): Promise<string> =>
  (await services.repo.saveAccount({ email: "rosa@example.com", firstName: "Rosa", lastName: "Bennett", phone: "2165550187", language: "en" })).id;

/** Rosa's employee mark, as stored. */
const markOf = async (memberId: string): Promise<boolean | undefined> => (await services.repo.findMemberById(memberId))?.employee;

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

/** The post's outcome: where it redirected, or the error it threw that was not a redirect. */
const post = (fields: Record<string, string>): Promise<string> => redirectOf(setEmployeeMark(form(fields)));

/** The post, wherever it lands: for the tests of what it writes. An error that is not a redirect still fails the test. */
const submit = async (fields: Record<string, string>): Promise<void> => {
  try {
    await setEmployeeMark(form(fields));
  } catch (e) {
    if (typeof (e as { redirectTo?: unknown } | null)?.redirectTo !== "string") throw e;
  }
};

describe("AC2 (issue 315) — an admin sets the mark and clears it", () => {
  it('AC2: employee "1" sets the posted member\'s mark, and "0" clears it', async () => {
    await signInAs("admin");
    const memberId = await rosa();
    await submit({ member: memberId, employee: "1" });
    expect(await markOf(memberId)).toBe(true);
    await submit({ member: memberId, employee: "0" });
    expect(await markOf(memberId)).toBe(false);
  });

  it("AC2: it writes as the admin, so the audit row names the admin's member id as who acted", async () => {
    const adminId = await signInAs("admin");
    const memberId = await rosa();
    const withActor = vi.spyOn(services.repo, "withActor");
    await submit({ member: memberId, employee: "1" });
    expect(withActor).toHaveBeenCalledWith({ member: adminId }, expect.any(Function));
    expect(await markOf(memberId)).toBe(true);
  });

  it.each([
    ["1", true],
    ["0", false],
  ])('AC2: posting employee "%s" to a member whose mark is already %s leaves it as it is', async (employee, mark) => {
    await signInAs("admin");
    const memberId = await rosa();
    await services.repo.setEmployee(memberId, mark);
    await submit({ member: memberId, employee });
    expect(await markOf(memberId)).toBe(mark);
    await submit({ member: memberId, employee });
    expect(await markOf(memberId)).toBe(mark);
  });
});

describe("AC3 (issue 315) — only an admin changes the mark", () => {
  it("AC3: a signed-in member whose role is not admin goes to /, and the mark is not written", async () => {
    await signInAs("member");
    const memberId = await rosa();
    const setEmployee = vi.spyOn(services.repo, "setEmployee");
    await expect(post({ member: memberId, employee: "1" })).resolves.toBe("/");
    expect(setEmployee).not.toHaveBeenCalled();
    expect(await markOf(memberId)).toBe(false);
  });

  it("AC3: a signed-out visitor is sent to /sign-in, and the mark is not written", async () => {
    const memberId = await rosa();
    const setEmployee = vi.spyOn(services.repo, "setEmployee");
    await expect(post({ member: memberId, employee: "1" })).resolves.toBe("/sign-in");
    expect(setEmployee).not.toHaveBeenCalled();
    expect(await markOf(memberId)).toBe(false);
  });
});

describe("AC8 (issue 315) — the admin lands back on the page they pressed it on", () => {
  it("AC8: a post carrying a product and a subscription goes to that subscription's member page, under its product (issue 385)", async () => {
    await signInAs("admin");
    const memberId = await rosa();
    await expect(post({ member: memberId, employee: "1", product: PRODUCT, subscription: SUBSCRIPTION })).resolves.toBe(
      `/admin/products/${PRODUCT}/members/${SUBSCRIPTION}`,
    );
  });

  it.each([
    ["no subscription field", {}],
    ["an empty subscription", { subscription: "" }],
    ["a subscription and no product (issue 385)", { subscription: SUBSCRIPTION }],
  ])("AC8: a post with %s goes to the member's account page", async (_what, extra) => {
    await signInAs("admin");
    const memberId = await rosa();
    await expect(post({ member: memberId, employee: "0", ...extra })).resolves.toBe(`/admin/members/account/${memberId}`);
  });

  it("AC8: the address is built from the subscription's id, so a subscription that reads as an address stays one segment of the member page's", async () => {
    await signInAs("admin");
    const memberId = await rosa();
    const subscription = "https://elsewhere.example/x";
    await expect(post({ member: memberId, employee: "1", product: PRODUCT, subscription })).resolves.toBe(
      `/admin/products/${PRODUCT}/members/${encodeURIComponent(subscription)}`,
    );
  });
});

describe("AC9 (issue 315) — a post that names nobody, or says neither on nor off, changes nothing", () => {
  it.each([
    ["an unknown member id", UNKNOWN_UUID],
    ["a member that isn't a UUID", "not-a-uuid"],
    ["no member", ""],
  ])("AC9: %s writes no member row and goes to /admin, whatever subscription the post carries", async (_what, member) => {
    await signInAs("admin");
    const memberId = await rosa();
    await expect(post({ member, employee: "1", subscription: SUBSCRIPTION })).resolves.toBe("/admin");
    expect(await markOf(memberId)).toBe(false);
  });

  it.each([
    [false, "true"],
    [false, "on"],
    [false, "2"],
    [true, ""],
    [true, "false"],
    [true, "01"],
  ])("AC9: a member whose mark is %s, posted employee %j, keeps it, and the admin goes to /admin, whatever subscription the post carries", async (mark, employee) => {
    await signInAs("admin");
    const memberId = await rosa();
    await services.repo.setEmployee(memberId, mark);
    await expect(post({ member: memberId, employee, subscription: SUBSCRIPTION })).resolves.toBe("/admin");
    expect(await markOf(memberId)).toBe(mark);
  });

  it("AC9: a post with no employee field keeps the mark and goes to /admin", async () => {
    await signInAs("admin");
    const memberId = await rosa();
    await services.repo.setEmployee(memberId, true);
    await expect(post({ member: memberId, subscription: SUBSCRIPTION })).resolves.toBe("/admin");
    expect(await markOf(memberId)).toBe(true);
  });
});
