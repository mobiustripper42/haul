/** Why `url` is not a usable `SITE_URL`, or `undefined` when it is (issue 334). An empty `url` counts as unset. Imports nothing: `next.config.ts` loads it. */
export function siteUrlProblem(url: string | undefined, production: boolean): string | undefined {
  if (!production) return undefined;
  if (!url) return "SITE_URL must be set in production";
  if (!url.startsWith("https://")) return "SITE_URL must start with https:// in production";
  return undefined;
}
