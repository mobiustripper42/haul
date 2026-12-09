import type { Metadata } from "next";
import type { ReactNode } from "react";
import { fontVariables } from "./fonts";
import "./globals.css";
import { getLanguage, getTranslator } from "./language";
import { PREVIEW_IMAGE } from "./paths";
import { getSiteUrl } from "./services";
import { SiteFooter } from "./site-footer";

// Every page reads the database or the session, so every page renders per request, never at build time.
// Stated here because, until issue 187, `getLanguage()` reading the lang cookie made every page per-request
// by accident; with no cookie read, `next build` prerendered pages and failed reaching for the database.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  const description = t("site.description");
  return {
    metadataBase: new URL(getSiteUrl()),
    description,
    openGraph: {
      type: "website",
      siteName: t("brand.name"),
      title: t("brand.name"),
      description,
      images: [{ url: PREVIEW_IMAGE.path, width: PREVIEW_IMAGE.width, height: PREVIEW_IMAGE.height, alt: t("supperClub.photoAlt") }],
    },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={await getLanguage()} className={fontVariables}>
      <body className="flex min-h-svh flex-col bg-surface-alt font-sans text-body text-ink">
        {children}
        {await SiteFooter()}
      </body>
    </html>
  );
}
