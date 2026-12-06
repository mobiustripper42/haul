// Issue 71, AC14: one shared function logs an event that fails to record. A failure goes no further
// than the log, which names the event and the member, never the client address a refusal carries.
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEmail } from "./adapters/fake-email.js";
import { InMemoryRepository } from "./adapters/in-memory-repository.js";
import type { EmailTemplateName } from "./email-templates.js";
import { EmailSendError, type EmailMessage } from "./ports/email.js";
import { errorFields, recordEventSafely, recordingEmail } from "./record-event.js";

const NOT_RECORDED = "audit event not recorded";
const ADDRESS = "203.0.113.7";

/** A failure as `pg` raises one: named "error", its code a SQLSTATE, its message carrying what a log must not. */
const pgError = (code: string): Error =>
  Object.assign(new Error("could not reach postgres://haul:hunter2@db/haul"), { name: "error", code });

const silenceErrors = () => vi.spyOn(console, "error").mockImplementation(() => {});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AC14 — recordEventSafely", () => {
  it("AC14: records the event through the repository it is given", async () => {
    const repo = new InMemoryRepository();
    const ada = await repo.createMember({ email: "ada@example.com" });
    await recordEventSafely(repo, { kind: "lock", memberId: ada.id });
    expect(repo.events()).toEqual([expect.objectContaining({ kind: "lock", memberId: ada.id })]);
  });

  it('AC14: a member\'s event that fails to record resolves, and logs "audit event not recorded" once with the event, the member id and errorFields — never the error\'s message', async () => {
    const repo = new InMemoryRepository();
    const ada = await repo.createMember({ email: "ada@example.com" });
    vi.spyOn(repo, "recordEvent").mockRejectedValue(pgError("57P01"));
    const errors = silenceErrors();

    await expect(recordEventSafely(repo, { kind: "sign_in_by_code", memberId: ada.id })).resolves.toBeUndefined();
    expect(errors.mock.calls).toEqual([[NOT_RECORDED, { event: "sign_in_by_code", memberId: ada.id, error: "error", code: "57P01" }]]);
  });

  it('AC14: a refusal that fails to record logs "audit event not recorded" with the event and errorFields — no member id, never the client address', async () => {
    const repo = new InMemoryRepository();
    vi.spyOn(repo, "recordEvent").mockRejectedValue(pgError("57P01"));
    const errors = silenceErrors();

    await expect(
      recordEventSafely(repo, {
        kind: "rate_limit_refusal",
        bucket: "sign-in-request",
        key: ADDRESS,
        windowStart: new Date("2026-10-28T14:00:00.000Z"),
      }),
    ).resolves.toBeUndefined();
    expect(errors.mock.calls).toEqual([[NOT_RECORDED, { event: "rate_limit_refusal", error: "error", code: "57P01" }]]);
    expect(JSON.stringify(errors.mock.calls)).not.toContain(ADDRESS);
  });
});

describe("AC14 — errorFields, moved with it", () => {
  it("AC14: an error with a string code gives its name and its code, never its message", () => {
    expect(errorFields(pgError("53300"))).toEqual({ error: "error", code: "53300" });
  });

  it("AC14: a failed send gives its name and its status, never its message", () => {
    expect(errorFields(new EmailSendError("Resend", 422, "resend-reply-body"))).toEqual({ error: "EmailSendError", status: 422 });
  });

  it("AC14: a code that is not a string is left out, and a thrown non-Error gives its type", () => {
    expect(errorFields(Object.assign(new Error("boom"), { code: 42 }))).toEqual({ error: "Error" });
    expect(errorFields("boom")).toEqual({ error: "string" });
  });
});

// Issue 341: recordingEmail, the email port getEmail() returns: it sends through the port it wraps, then records one
// email_sent row on the message's member under system:email, through recordEventAs, so a failed write stops no email.
describe("AC1, AC4–AC7 (issue 341) — recordingEmail", () => {
  const SENT_AT = new Date("2026-10-28T14:25:30.000Z");

  /** A message for `memberId`, as a send site builds one. */
  const messageFor = (memberId: string, template: EmailTemplateName = "receipt"): EmailMessage => ({
    to: "ada@example.com",
    subject: "Your receipt",
    text: "Paid $50 for the week of January 10.",
    memberId,
    template,
  });

  /** A repository holding one member, and the port wrapping a FakeEmail on a fixed clock. */
  async function setUp() {
    const repo = new InMemoryRepository();
    const ada = await repo.createMember({ email: "ada@example.com" });
    const inner = new FakeEmail({ now: () => new Date(SENT_AT) });
    return { repo, ada, inner, email: recordingEmail(inner, () => repo) };
  }

  it("AC1 (issue 341): the message goes to the wrapped port unchanged, and its receipt comes back", async () => {
    const { ada, inner, email } = await setUp();
    const message = messageFor(ada.id);
    expect(await email.send(message)).toEqual({ sentAt: SENT_AT, id: "fake-0" });
    expect(inner.sent).toEqual([message]);
  });

  it("AC1 (issue 341): a send the provider accepts writes one email_sent row on the member, under system:email, with the template and the provider's id", async () => {
    const { repo, ada, email } = await setUp();
    await email.send(messageFor(ada.id, "receipt"));
    expect(repo.events()).toEqual([{ kind: "email_sent", memberId: ada.id, detail: { template: "receipt", messageId: "fake-0" }, actor: { system: "email" } }]);
  });

  it("AC4 (issue 341): a provider that gives no id still gets the row, with the template and no messageId", async () => {
    const { repo, ada, inner, email } = await setUp();
    vi.spyOn(inner, "send").mockResolvedValue({ sentAt: SENT_AT });
    await email.send(messageFor(ada.id, "cardDeclined"));
    expect(repo.events()).toEqual([{ kind: "email_sent", memberId: ada.id, detail: { template: "cardDeclined" }, actor: { system: "email" } }]);
  });

  it("AC5 (issue 341): a send the provider rejects records nothing, and the caller gets the provider's error", async () => {
    const { repo, ada, inner, email } = await setUp();
    const failure = new EmailSendError("Resend", 422, "resend-reply-body");
    vi.spyOn(inner, "send").mockRejectedValue(failure);
    await expect(email.send(messageFor(ada.id))).rejects.toBe(failure);
    expect(repo.events()).toEqual([]);
  });

  it('AC6 (issue 341): a write that fails still hands back the receipt, and logs "audit event not recorded" once with email_sent, the member id and errorFields', async () => {
    const { repo, ada, email } = await setUp();
    vi.spyOn(repo, "recordEvent").mockRejectedValue(pgError("57P01"));
    const errors = silenceErrors();

    expect(await email.send(messageFor(ada.id))).toEqual({ sentAt: SENT_AT, id: "fake-0" });
    expect(errors.mock.calls).toEqual([[NOT_RECORDED, { event: "email_sent", memberId: ada.id, error: "error", code: "57P01" }]]);
  });

  it('AC6 (issue 341): a repository that cannot be had at send, its getter throwing, is logged the same way, and the receipt still comes back', async () => {
    const inner = new FakeEmail({ now: () => new Date(SENT_AT) });
    const email = recordingEmail(inner, () => {
      throw new Error("DATABASE_URL must be set in production");
    });
    const errors = silenceErrors();

    expect(await email.send(messageFor("6f1c2a52-8f7e-4c3b-9d0a-1b2c3d4e5f60"))).toEqual({ sentAt: SENT_AT, id: "fake-0" });
    expect(errors.mock.calls).toEqual([[NOT_RECORDED, { event: "email_sent", memberId: "6f1c2a52-8f7e-4c3b-9d0a-1b2c3d4e5f60", error: "Error" }]]);
  });

  it.each(["signInCode", "emailChangeCode"] as const)(
    "AC7 (issue 341): the %s email's row holds only the template and the message id: no code, subject, body or address",
    async (template) => {
      const { repo, ada, email } = await setUp();
      const message: EmailMessage = {
        to: "ada.new@example.com",
        subject: "Your sign-in code",
        text: "Your code is 042517.",
        memberId: ada.id,
        template,
      };
      await email.send(message);
      expect(repo.events()).toEqual([{ kind: "email_sent", memberId: ada.id, detail: { template, messageId: "fake-0" }, actor: { system: "email" } }]);
      const recorded = JSON.stringify(repo.events());
      for (const secret of ["042517", message.to, message.subject, message.text]) expect(recorded).not.toContain(secret);
    },
  );
});
