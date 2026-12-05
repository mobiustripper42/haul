// The Supper Club page's frame, and the one home for it: the header, the shell and the left column. The
// Supper Club page and its pane pages (Create Account and sign-in, each with its code step, and the signup
// confirmation and the already-a-member page) call it with their card as `children`, which stands on the
// right where the Join card stands. Called inline,
// `await JoinPage(...)`, as `SiteHeader` is, because `findAll` does not enter a component.
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { returnToOr } from "@core/return-to.js";
import { BulletList } from "../../components/ui/bullet-list";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { DishRows } from "../../components/ui/dish-rows";
import { Eyebrow } from "../../components/ui/eyebrow";
import { Heading } from "../../components/ui/heading";
import { Hint } from "../../components/ui/hint";
import { Panel } from "../../components/ui/panel";
import { Photo } from "../../components/ui/photo";
import { SectionTitle } from "../../components/ui/section-title";
import { Shell } from "../../components/ui/shell";
import { TextLink } from "../../components/ui/text-link";
import week1 from "../../public/photos/supper-club-week-1.jpg";
import { getTranslator } from "../language";
import { SUPPER_CLUB_PATH } from "./paths";
import { getFarmContactEmail } from "../services";
import { RETURN_TO_COOKIE, getSignedInMember } from "../session";
import { SiteHeader } from "../site-header";

const EVERY_WEEK = [
  "supperClub.item.protein",
  "supperClub.item.grain",
  "supperClub.item.veggie",
  "supperClub.item.salad",
  "supperClub.item.soup",
] as const;

/** The sample week's four dishes that are on both menus (issue 322), in the order the every-week list names their kinds. */
const SAMPLE_KINDS = ["grain", "veggie", "salad", "soup"] as const;

/**
 * The header (it reads who is signed in itself: Sign in for a visitor, Sign out for a member), then the
 * left column, then `children`. `pane` is which pane the page shows: "none" for the Supper Club page,
 * which keeps its left column and header link at every width; a pane hides the left column below `lg`.
 * The two account panes (Create Account and sign-in) also hide the header link there, mark the header's
 * Sign in as current on the sign-in pane, and send a signed-in member to the Supper Club page; "done" and
 * "already" are for a signed-in member, so they send nobody away. The Supper Club page itself (`pane` "none") marks its own header
 * link as the page showing (issue 260); a pane page marks none.
 */
export async function JoinPage({
  pane,
  children,
}: {
  pane: "none" | "create-account" | "sign-in" | "done" | "already";
  children: ReactNode;
}) {
  const [t, member] = await Promise.all([getTranslator(), getSignedInMember()]);
  const accountPane = pane === "create-account" || pane === "sign-in";
  if (accountPane && member) redirect(SUPPER_CLUB_PATH);
  const account = pane === "sign-in" ? "sign-in-current" : "sign-in";
  const wide = pane === "none" ? "" : " wide-only";
  const contact = getFarmContactEmail();
  return (
    <>
      {await SiteHeader({ account, wideOnly: accountPane, ...(pane === "none" ? { current: "supper-club" as const } : {}) })}
      <Shell width={pane === "none" ? "page" : "pane"}>
        <section className={`flex min-w-0 flex-1 flex-col gap-5${wide}`}>
          <div className="flex flex-col gap-2">
            <Eyebrow tone="muted">{t("supperClub.eyebrow")}</Eyebrow>
            <Heading>{t("supperClub.title")}</Heading>
          </div>
          <Photo file={week1} alt={t("supperClub.photoAlt")} />
          <p>{t("supperClub.welcome")}</p>
          <p className="narrow-only">
            <Button kind="secondary" href="#join">
              {t("supperClub.jump")}
            </Button>
          </p>
          <Card width="fill">
            <SectionTitle>{t("supperClub.everyWeek")}</SectionTitle>
            <BulletList numbered items={EVERY_WEEK.map((key) => t(key))} />
          </Card>
          <Panel title={t("supperClub.sampleTitle")}>
            <Hint>{t("supperClub.sampleNote")}</Hint>
            <DishRows
              rows={[
                {
                  kind: t("supperClub.sample.protein.kind"),
                  dishes: [
                    {
                      mark: t("supperClub.sampleHerbivore"),
                      name: t("supperClub.sample.protein.herbivore.name"),
                      description: t("supperClub.sample.protein.herbivore.description"),
                    },
                    { mark: t("supperClub.sampleOmnivore"), name: t("supperClub.sample.protein.omnivore.name") },
                  ],
                },
                ...SAMPLE_KINDS.map((kind) => ({
                  kind: t(`supperClub.sample.${kind}.kind`),
                  dishes: [{ name: t(`supperClub.sample.${kind}.name`), description: t(`supperClub.sample.${kind}.description`) }],
                })),
              ]}
            />
          </Panel>
          <p>{t("supperClub.atLaunch")}</p>
          <p>{t("supperClub.someWeeks")}</p>
          <p>{t("supperClub.signUps")}</p>
          <p>
            <strong className="font-semibold">{t("supperClub.pickupWhen")}</strong> {t("supperClub.pickupWhere")}
          </p>
          {contact !== undefined && (
            <p className="text-ink-muted">
              {t("supperClub.contactLead")} <TextLink href={`mailto:${contact}`}>{contact}</TextLink>
              {t("supperClub.contactEnd")}
            </p>
          )}
        </section>
        <section id="join" className="min-w-0 flex-1">
          {children}
        </section>
      </Shell>
    </>
  );
}

/**
 * "Back to your choices" above a pane's heading, for lg and wider: the return path in the cookie, or the
 * Supper Club page when there is none, or `/` when what is held is unsafe (`returnToOr`).
 */
export async function BackToChoices() {
  const [t, cookieStore] = await Promise.all([getTranslator(), cookies()]);
  return (
    <p className="wide-only">
      <Button kind="quiet" href={returnToOr(cookieStore.get(RETURN_TO_COOKIE)?.value, SUPPER_CLUB_PATH)} back flush>
        {t("supperClub.backToChoices")}
      </Button>
    </p>
  );
}
