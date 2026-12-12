// Next's request hook (formerly middleware; not the Cloudflare proxy DEC-002 is about). A page cannot name its own address
// while it draws, so this copies each page request's path and query into `PATH_HEADER`, which `currentPath` reads back for the
// header's Sign in and the guards' redirect (issue 267). It only copies: access is decided by the page or action itself
// (DEC-018), never here.
import { NextResponse, type NextRequest } from "next/server";
import { PATH_HEADER } from "./app/current-path";

export function proxy(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

/** Pages only: not `_next/`, `api/`, `photos/`, `fonts/` nor any path with a file extension. */
export const config = { matcher: ["/((?!_next/|api/|photos/|fonts/|.*\\.).*)"] };
