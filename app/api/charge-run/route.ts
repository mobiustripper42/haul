import { CHARGE_RUN_ACTOR, runCharges } from "@core/charge-run.js";
import { ACCOUNT_CARD_PATH } from "@core/account-paths.js";
import { siteLink } from "@core/email-templates.js";
import { recordFiring } from "@core/record-event.js";
import { ACCOUNT_PATH } from "../../paths";
import { getEmail, getPayments, getRepository, getSiteUrl } from "../../services";
import { authorizedCron } from "../cron-auth";

const CHARGE_RUN_PATH = "/api/charge-run";

/**
 * Fires the charge run once (DEC-003) and answers with its report as JSON; anything but the secret is a plain 404, so the
 * route is invisible to a scan. Every authorized firing leaves one `charge_run` event, its report or the error it died of (DEC-071).
 */
export async function GET(request: Request): Promise<Response> {
  if (!authorizedCron(request)) return new Response(null, { status: 404 });
  const repo = getRepository();
  const report = await recordFiring(repo, CHARGE_RUN_ACTOR, "charge_run", CHARGE_RUN_PATH, () => {
    const siteUrl = getSiteUrl();
    return runCharges({
      repo,
      payments: getPayments(),
      email: getEmail(),
      now: new Date(),
      clock: () => new Date(),
      siteUrl,
      accountUrl: siteLink(siteUrl, ACCOUNT_PATH),
      cardUrl: siteLink(siteUrl, ACCOUNT_CARD_PATH),
    });
  });
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}
