import type { NextConfig } from "next";
// Extensionless: Next loads this file through its own `.ts` hook, which resolves no `.js` specifier or `@core` alias. Only `npm run build` catches the wrong form.
import { siteUrlProblem } from "./src/site-url";

// A Vercel production build stops on a bad SITE_URL, rather than serving a site whose pages all 500 (issue 334).
const problem = siteUrlProblem(process.env.SITE_URL, process.env.VERCEL_ENV === "production");
if (problem) throw new Error(problem);

export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  // The e2e server builds into its own directory, so it holds its own dev lock and starts beside
  // `npm run dev` on 4000 (DEC-023). Unset otherwise: Next's default is `.next`.
  ...(process.env.E2E === "1" ? { distDir: ".next-e2e" } : {}),
  // Off, or `next dev` writes an `AGENTS.md` at the repo root whenever an AI agent starts it, and
  // re-creates it if deleted. Claude Code reads `CLAUDE.md`, not `AGENTS.md`.
  agentRules: false,
  // The dev server is reached over Tailscale at `mill-dev:4000`, not localhost. Next refuses its
  // dev endpoints, the HMR socket included, for an origin not listed here, which breaks hot reload
  // and hydration. Dev only; the production build is unaffected.
  allowedDevOrigins: ["mill-dev"],
  // AVIF as well as WebP; Next's default is WebP only. Widths and qualities stay at Next's defaults.
  images: { formats: ["image/avif", "image/webp"] },
  // Lets the bundler resolve the core's NodeNext `.js` specifiers to their `.ts` sources, so the
  // app imports the core through @core/* with no compile step. This is a webpack feature, which is
  // why dev and build run with --webpack: Turbopack fails on `@core/money.js` (DEC-012).
  experimental: {
    extensionAlias: {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
    },
  },
};

export default nextConfig;
