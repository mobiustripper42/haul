import { EmailSendError, type EmailPort } from "./ports/email.js";
import type { Actor, AuditEvent, Repository } from "./ports/repository.js";
import type { ChargeRunReport } from "./charge-run.js";
import type { MenuRunReport } from "./menu-run.js";

/**
 * What a log says about an error: its name, its `code` when that is a string (a Postgres SQLSTATE,
 * or a Node system code like ECONNREFUSED) and a failed send's status. Never its message: Resend's
 * carries its whole reply and a connection error's carries the connection string.
 */
export function errorFields(error: unknown): { error: string; code?: string; status?: number } {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return {
    error: error instanceof Error ? error.name : typeof error,
    ...(typeof code === "string" ? { code } : {}),
    ...(error instanceof EmailSendError ? { status: error.status } : {}),
  };
}

/** The one log line for an event that was not recorded: the event and the member (a run's firing, its cron path), never the client address a refusal carries. */
function logEventNotRecorded(event: AuditEvent, error: unknown): void {
  console.error("audit event not recorded", {
    event: event.kind,
    ...("path" in event ? { path: event.path } : event.kind === "rate_limit_refusal" ? {} : { memberId: event.memberId }),
    ...errorFields(error),
  });
}

/**
 * Records an audit event. A failure is logged and goes no further: what the caller was doing goes
 * ahead, so `audit_log` can have gaps that only the server log shows.
 */
export async function recordEventSafely(repo: Repository, event: AuditEvent): Promise<void> {
  try {
    await repo.recordEvent(event);
  } catch (error) {
    logEventNotRecorded(event, error);
  }
}

/**
 * Records an audit event in a transaction of its own, under `actor`. Like `recordEventSafely`, a
 * failure goes no further, and that includes the transaction's own: a rejection from `withActor`
 * (connect, begin, set_config, commit) is logged, once, the same way as a failed write.
 */
export async function recordEventAs(repo: Repository, actor: Actor, event: AuditEvent): Promise<void> {
  try {
    await repo.withActor(actor, (scoped) => scoped.recordEvent(event));
  } catch (error) {
    logEventNotRecorded(event, error);
  }
}

/**
 * Issue 340: runs one firing of a scheduled run and records it under `actor`, keyed on the cron `path`: `{ report }`
 * when `fire` resolves, `{ error: errorFields(error) }` when it throws, which it then rethrows. Recorded through
 * `recordEventAs`, so a failed audit write never stops the run.
 */
export async function recordFiring<R extends ChargeRunReport | MenuRunReport>(
  repo: Repository,
  actor: Actor,
  kind: "charge_run" | "menu_run",
  path: string,
  fire: () => Promise<R>,
): Promise<R> {
  let report: R;
  try {
    report = await fire();
  } catch (error) {
    await recordEventAs(repo, actor, { kind, path, detail: { error: errorFields(error) } });
    throw error;
  }
  await recordEventAs(repo, actor, { kind, path, detail: { report } });
  return report;
}

/** Issue 341: the actor an `email_sent` row is recorded under. */
export const EMAIL_ACTOR: Actor = { system: "email" };

/**
 * Issue 341 (DEC-072): the email port that sends through `inner`, then records `email_sent` for the message's member
 * under `EMAIL_ACTOR`: the template and the provider's id, never the code, subject, body or address. A send that
 * rejects records nothing and rejects as before. The repository is reached only at send, inside the never-fails path:
 * a failed write, or a `repo()` that throws, is logged as `audit event not recorded` and the send stands.
 */
export function recordingEmail(inner: EmailPort, repo: () => Repository): EmailPort {
  return {
    async send(message) {
      const receipt = await inner.send(message);
      const event: AuditEvent = {
        kind: "email_sent",
        memberId: message.memberId,
        detail: { template: message.template, ...(receipt.id === undefined ? {} : { messageId: receipt.id }) },
      };
      try {
        await recordEventAs(repo(), EMAIL_ACTOR, event);
      } catch (error) {
        logEventNotRecorded(event, error);
      }
      return receipt;
    },
  };
}
