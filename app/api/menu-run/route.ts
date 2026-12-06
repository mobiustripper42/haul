import { siteLink } from "@core/email-templates.js";
import { MENU_RUN_ACTOR, runMenuRun, type MenuRunReport } from "@core/menu-run.js";
import { recordFiring } from "@core/record-event.js";
import { ACCOUNT_WEEKS_PATH, ADMIN_WEEKS_PATH } from "../../paths";
import { getEmail, getMenuEmailWeekday, getRepository, getSessionSecret, getSiteUrl } from "../../services";
import { authorizedCron } from "../cron-auth";

const MENU_RUN_PATH = "/api/menu-run";

/**
 * Fires the menu run once (issue 141, DEC-036) and answers with its report as JSON. Anything but the secret is a plain
 * 404 whatever `MENU_EMAIL_WEEKDAY` holds, so the route is invisible to a scan; a weekday that is not 0 to 6 is a 500
 * with no body, and nothing is sent. Every authorized firing leaves one `menu_run` event, its report or the error it
 * died of, the bad weekday's included (DEC-071).
 */
export async function GET(request: Request): Promise<Response> {
  if (!authorizedCron(request)) return new Response(null, { status: 404 });
  const repo = getRepository();
  // Set only by the weekday read, inside the firing so its error is recorded; the catch below turns that one throw into
  // the bodyless 500 and lets every other throw propagate.
  let badWeekday = false;
  let report: MenuRunReport;
  try {
    report = await recordFiring(repo, MENU_RUN_ACTOR, "menu_run", MENU_RUN_PATH, async () => {
      let emailWeekday: number;
      try {
        emailWeekday = getMenuEmailWeekday();
      } catch (error) {
        badWeekday = true;
        throw error;
      }
      const siteUrl = getSiteUrl();
      return runMenuRun({
        repo,
        email: getEmail(),
        now: new Date(),
        siteUrl,
        accountWeeksUrl: siteLink(siteUrl, ACCOUNT_WEEKS_PATH),
        adminWeeksUrl: siteLink(siteUrl, ADMIN_WEEKS_PATH),
        emailWeekday,
        sessionSecret: getSessionSecret(),
      });
    });
  } catch (error) {
    if (badWeekday) return new Response(null, { status: 500 });
    throw error;
  }
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}
