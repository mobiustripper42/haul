import type { ReactElement, ReactNode } from "react";
import { formatUsdWhole } from "@core/money.js";
import { pricesOf, requireSupperClub, type ProductWithOptions } from "@core/products.js";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Eyebrow } from "../components/ui/eyebrow";
import { Heading } from "../components/ui/heading";
import { Photo, type PhotoFile } from "../components/ui/photo";
import { Shell } from "../components/ui/shell";
import { TextLink } from "../components/ui/text-link";
import csaPhoto from "../public/photos/csa-harvest.avif";
import supperClubPhoto from "../public/photos/supper-club-week-1.jpg";
import { CSA_PATH } from "./csa/paths";
import { findSeason } from "./csa/season";
import { currentPath, withReturnTo } from "./current-path";
import { getTranslator } from "./language";
import { MENU_PATH } from "./paths";
import { getRepository } from "./services";
import { getSignedInMember } from "./session";
import { SiteHeader } from "./site-header";
import { PANE_SIGN_IN_PAGES, SUPPER_CLUB_PATH } from "./supper-club/paths";

/** One product's card on the landing page (issue 98): its photo, its words, its price line, then the buttons each card hands it. */
function ProductCard({
  photo,
  alt,
  eyebrow,
  title,
  body,
  prices,
  children,
}: {
  photo: PhotoFile;
  alt: string;
  eyebrow: string;
  title: string;
  body: string;
  prices: string;
  children: ReactNode;
}) {
  return (
    <Card width="fill">
      <Photo file={photo} alt={alt} crop="4:3" />
      <div className="flex flex-col gap-2">
        <Eyebrow tone="muted">{eyebrow}</Eyebrow>
        <Heading level={2}>{title}</Heading>
      </div>
      <p>{body}</p>
      <p className="font-semibold">{prices}</p>
      {children}
    </Card>
  );
}

/** The least and the greatest price the product's picks come to, written whole-dollar, as the confirmation boxes write one. */
const priceRange = (product: ProductWithOptions): { low: string; high: string } => {
  const prices = pricesOf(product);
  return { low: formatUsdWhole(Math.min(...prices)), high: formatUsdWhole(Math.max(...prices)) };
};

/**
 * The landing page at `/` (issue 98): what the farm sells, one card per product on sale, then, signed out, Sign in (its link holds
 * the page, issue 267); signed in, `/` stays the landing and the line is left out. The Supper Club's card is always there; the CSA's only while a season is current (`findSeason`), as the header's CSA shares
 * link is. Phase 4's product builder redoes the page.
 */
export async function Landing(): Promise<ReactElement> {
  const [t, supperClub, season, member, path] = await Promise.all([
    getTranslator(),
    requireSupperClub(getRepository()),
    findSeason(),
    getSignedInMember(),
    currentPath(),
  ]);
  return (
    <>
      {await SiteHeader({ account: "sign-in" })}
      <Shell>
        <div className="flex w-full max-w-page flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Eyebrow tone="muted">{t("landing.eyebrow")}</Eyebrow>
            <Heading>{t("landing.title")}</Heading>
            <p>{t("landing.intro")}</p>
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ProductCard
              photo={supperClubPhoto}
              alt={t("landing.supperClub.photoAlt")}
              eyebrow={t("landing.supperClub.eyebrow")}
              title={t("landing.supperClub.title")}
              body={t("landing.supperClub.body")}
              prices={t("landing.supperClub.prices", priceRange(supperClub))}
            >
              <Button kind="primary" href={SUPPER_CLUB_PATH} full>
                {t("supperClub.joinTitle")}
              </Button>
              <div className="flex justify-center">
                <Button kind="quiet" href={MENU_PATH} flush>
                  {t("landing.seeMenu")}
                </Button>
              </div>
            </ProductCard>
            {season && (
              <ProductCard
                photo={csaPhoto}
                alt={t("landing.csa.photoAlt")}
                eyebrow={t("csa.eyebrow")}
                title={t("csa.title")}
                body={t("landing.csa.body")}
                prices={t("landing.csa.prices", priceRange(season))}
              >
                <Button kind="primary" href={CSA_PATH} full>
                  {t("csa.buyTitle")}
                </Button>
              </ProductCard>
            )}
          </div>
          {!member && (
            <p className="text-ink-muted">
              {t("landing.alreadyMember")} <TextLink href={withReturnTo(PANE_SIGN_IN_PAGES.start, path)}>{t("landing.signIn")}</TextLink>
            </p>
          )}
        </div>
      </Shell>
    </>
  );
}
