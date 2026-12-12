// The page's own address, which `proxy.ts` copies into a request header because a page cannot read its own path while it
// draws, and the one home for `<start>?returnTo=<path>`: the guards' redirect to sign-in, the header's Sign in, the landing's
// sign-in line and the two forms' links to each other all build it with `withReturnTo` (issue 267).
import { headers } from "next/headers";

/** The request header `proxy.ts` copies each page request's path and query into. */
export const PATH_HEADER = "x-haul-path";

/** The query, and the hidden form field, holding the page a sign-in returns to. */
export const RETURN_PARAM = "returnTo";

/**
 * The page's path and query, read from `PATH_HEADER`; `null` when the header is missing, which is every address the proxy's
 * matcher leaves out and every unit test: there a link carries no `returnTo` and the person lands as with no page held.
 */
export async function currentPath(): Promise<string | null> {
  return (await headers()).get(PATH_HEADER);
}

/** `start` alone when `path` is `null`, otherwise `start` with `returnTo` set to `path` as one encoded query value. */
export function withReturnTo(start: string, path: string | null): string {
  return path === null ? start : `${start}?${RETURN_PARAM}=${encodeURIComponent(path)}`;
}
