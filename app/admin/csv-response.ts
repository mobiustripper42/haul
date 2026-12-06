import type { Member } from "@core/members.js";
import type { Repository } from "@core/ports/repository.js";
import { recordEventAs } from "@core/record-event.js";

/** A CSV as the download every admin spreadsheet sends (issue 142): UTF-8, an attachment under `filename`, and never cached. */
export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Issue 340: records the admin's download of `file`, holding `rows` rows, as their own `export` event, through
 * `recordEventAs`, so a failed audit write never stops the download.
 */
export async function recordExport(repo: Repository, admin: Member, file: string, rows: number): Promise<void> {
  await recordEventAs(repo, { member: admin.id }, { kind: "export", memberId: admin.id, detail: { file, rows } });
}
