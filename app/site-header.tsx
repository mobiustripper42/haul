import type { MessageKey } from "@core/i18n.js";
import { adminSections, requireSupperClub, type ProductWithOptions } from "@core/products.js";
import { Button } from "../components/ui/button";
import { MenuDrawer } from "../components/ui/menu-drawer";
import { MenuScript } from "../components/ui/menu-script";
import { ProductBackLink, ProductBand } from "../components/ui/product-band";
import { SiteBar } from "../components/ui/site-bar";
import { Wordmark } from "../components/ui/wordmark";
import { CSA_PATH } from "./csa/paths";
import { findSeason, loadShare } from "./csa/season";
import { RETURN_PARAM, currentPath, withReturnTo } from "./current-path";
import { getTranslator } from "./language";
import {
  ACCOUNT_HISTORY_PATH,
  ACCOUNT_PATH,
  ACCOUNT_WEEKS_PATH,
  ADMIN_HANDBOOK_PATH,
  ADMIN_PATH,
  CREATE_ACCOUNT_PAGES,
  MENU_PATH,
  SIGN_IN_PAGES,
  adminProductPath,
} from "./paths";
import { getRepository } from "./services";
import { getSignedInMember } from "./session";
import { signOut } from "./sign-in/actions";
import { PANE_CREATE_PAGES, PANE_SIGN_IN_PAGES, SUPPER_CLUB_PATH } from "./supper-club/paths";

export type Current =
  | "supper-club"
  | "csa"
  | "menu"
  | "account"
  | "weeks"
  | "admin-products"
  | "admin-members"
  | "admin-menus"
  | "admin-weeks"
  | "admin-lists"
  | "admin-handbook";

/** `current` is the page the link marks; History has none, for the server never sees the part of its address after `#` (issue 243). */
type NavLink = { current?: Current; href: string; label: MessageKey };

/** The Supper Club link, first of the links of a member with no active subscription (issue 260) and of a share holder's (issue 289). */
const SUPPER_CLUB_LINK: NavLink = { current: "supper-club", href: SUPPER_CLUB_PATH, label: "header.supperClub" };

/** The CSA shares link (issue 98): for anyone without a share while a season is current. */
const CSA_LINK: NavLink = { current: "csa", href: CSA_PATH, label: "header.csaShares" };

/** This week's menu (issue 260): the member header's, for a member with neither a subscription nor a share, drawn after the product links. */
const MENU_LINK: NavLink = { current: "menu", href: MENU_PATH, label: "header.thisWeeksMenu" };

/**
 * The product links, drawn in front of `MEMBER_LINKS` and, signed out, before Sign in (issue 98): Supper Club for anyone with no active
 * subscription, then CSA shares for anyone with no share while a season is current (`season`). Signed out is `productLinks(false, false, season)`.
 */
const productLinks = (hasSubscription: boolean, hasShare: boolean, season: boolean): NavLink[] => [
  ...(hasSubscription ? [] : [SUPPER_CLUB_LINK]),
  ...(!hasShare && season ? [CSA_LINK] : []),
];

/** The member links in order, drawn twice from here: in the bar, and in the drawer. */
const MEMBER_LINKS: readonly NavLink[] = [
  { current: "account", href: ACCOUNT_PATH, label: "header.yourAccount" },
  { current: "weeks", href: ACCOUNT_WEEKS_PATH, label: "header.weeks" },
  { href: ACCOUNT_HISTORY_PATH, label: "header.history" },
];

/** The Admin interface's links on the product list and the Handbook, in the bar and in the drawer: Handbook alone (issue 291). */
const LIST_LINKS: readonly NavLink[] = [{ current: "admin-handbook", href: ADMIN_HANDBOOK_PATH, label: "admin.nav.handbook" }];

/** The Admin interface's links on a product's pages (issue 291): the sections `adminSections` gives it, in order, each marking its own page. */
const adminProductLinks = (product: ProductWithOptions): NavLink[] =>
  adminSections(product).map((section) => ({ current: `admin-${section}`, href: adminProductPath(product.id, section), label: `admin.nav.${section}` }));

/**
 * The Member interface's links (issue 98): the product links for what the member holds, This week's menu after them for a member with
 * neither a subscription nor a share, then `MEMBER_LINKS`. A share is read only while a season is current; with none, CSA shares is
 * left out, and a share can be none.
 */
async function memberLinks(memberId: string, hasSubscription: boolean): Promise<NavLink[]> {
  const season = (await findSeason()) !== null;
  const hasShare = season && (await loadShare(memberId)) !== null;
  return [...productLinks(hasSubscription, hasShare, season), ...(hasSubscription || hasShare ? [] : [MENU_LINK]), ...MEMBER_LINKS];
}

/** The Sign out form: a menu entry, the one that is a `<button>`, so it reads muted (issue 159). In the bar it is set apart from the links, by `apart`, unless the switch before it does that; at the drawer's foot it is a full row. */
function SignOutButton({ label, inBar, apart }: { label: string; inBar?: true; apart?: true }) {
  return (
    <form action={signOut} {...(inBar && apart ? { className: "ml-2" } : {})}>
      <Button kind="menu" nowrap type="submit" {...(inBar ? {} : { full: true })}>
        {label}
      </Button>
    </form>
  );
}

/** The switch between the two interfaces an admin has: a secondary link, drawn once and used in the bar and at the drawer's foot. In the bar it carries the `ml-2` that sets Sign out apart, and Sign out follows at the bar's own gap. Never marked as the page showing (issue 266). */
function SwitchLink({ href, label, inBar }: { href: string; label: string; inBar?: true }) {
  const button = (
    <Button kind="secondary" nowrap href={href} {...(inBar ? {} : { full: true })}>
      {label}
    </Button>
  );
  return inBar ? <div className="ml-2">{button}</div> : button;
}

/** The four pages that start a sign-in or an account (issue 267, AC15): on these the header's Sign in returns to what they hold, not to themselves. */
const FLOW_STARTS: readonly string[] = [SIGN_IN_PAGES.start, CREATE_ACCOUNT_PAGES.start, PANE_SIGN_IN_PAGES.start, PANE_CREATE_PAGES.start];

/** The page a header's Sign in returns to: `path`, or on one of `FLOW_STARTS` the `returnTo` in its query, `null` when it has none. */
function returnTarget(path: string | null): string | null {
  if (path === null) return null;
  const url = new URL(path, "https://site.invalid");
  return FLOW_STARTS.includes(url.pathname) ? url.searchParams.get(RETURN_PARAM) : path;
}

/**
 * The header every public page opens with: the farm's name. Signed in, the header reads the session
 * itself and is one bar (issue 159): at 1024px and wider the member links (Your account, Upcoming weeks,
 * History, and, for a member with no active subscription, Supper Club and This week's menu before them, issue 260, or Supper Club alone for one holding a share, issue 289), and Sign out; below it all of
 * it is in a drawer from the right, with Sign out at its foot. An admin sees one interface at a time (issue 266): on a page whose
 * `current` starts `admin-` the Admin interface, and on every other page the member links,
 * each followed by a switch to the other interface, right before Sign out. The Admin interface has two headers (issue 291): a
 * product's page hands it its `product`, and the header holds that product's links (`adminSections`) under a band naming it that
 * leads back to the product list, and in the drawer the product's name first; the product list and the Handbook hand it none,
 * and it holds Handbook alone, with no band. `current` names the page showing: its link is marked
 * in both. Signed out (issue 98) the header has the same bar and drawer, holding the product links (`productLinks`), and `account` adds
 * a link after them: "sign-in" a secondary Sign in to the Supper Club's sign-in pane holding the page the header is on (`returnTo`, issue 267),
 * "sign-in-current" the same link marked as the page showing, "none" nothing. `wideOnly` leaves a Sign in
 * out of the drawer's foot, for a pane page whose card already is the sign-in. Called inline,
 * `{await SiteHeader({ account })}`, as `JoinPage` is.
 */
export async function SiteHeader({
  account,
  wideOnly,
  current,
  product,
}: {
  account: "none" | "sign-in" | "sign-in-current";
  wideOnly?: boolean;
  current?: Current;
  product?: ProductWithOptions;
}) {
  const [t, member, path] = await Promise.all([getTranslator(), getSignedInMember(), currentPath()]);
  // Sign in carries the page it is drawn on, so signing in lands back on it (issue 267). On a sign-in or Create Account page, whose
  // own address is no page to return to, it carries the page that one holds in its query, and nothing when it holds none.
  const signInHref = withReturnTo(PANE_SIGN_IN_PAGES.start, returnTarget(path));
  const signIn = (
    <Button kind="secondary" href={signInHref} current={account === "sign-in-current"}>
      {t("home.signIn")}
    </Button>
  );
  const links = (list: readonly NavLink[], full: boolean) =>
    list.map((link) => (
      <Button key={link.href} kind="menu" nowrap full={full} href={link.href} current={link.current !== undefined && current === link.current}>
        {t(link.label)}
      </Button>
    ));
  const admin = member?.role === "admin";
  // One value decides the interface: an admin on a page that marks itself an admin page (issue 266).
  const adminInterface = member?.role === "admin" && current?.startsWith("admin-") === true;
  const wordmark = <Wordmark name={t("brand.name")} byline={t("brand.byline")} href={adminInterface ? ADMIN_PATH : "/"} />;
  if (member) {
    const repo = getRepository();
    const supperClub = await requireSupperClub(repo);
    // The read the Supper Club page uses to decide who is already a member, so the links show exactly when that page lets them join (issue 260).
    const active = await repo.findActiveSubscription(member.id, supperClub.id);
    // Issue 98: the season and the share are read for every member in the Member interface, since an active member with no share
    // gets CSA shares too; the Admin interface reads neither.
    const pageLinks = adminInterface
      ? product
        ? adminProductLinks(product)
        : LIST_LINKS
      : await memberLinks(member.id, active !== null);
    // The switch crosses to the other interface: from the Admin one to Your account, from the Member one to Members.
    const switchTo = adminInterface ? { href: ACCOUNT_PATH, label: t("header.yourAccount") } : { href: ADMIN_PATH, label: t("header.admin") };
    // Issue 291: a product's page names its product in a band under the bar and first in the drawer, both leading back to the list.
    const back = adminInterface && product ? { name: product.name, href: ADMIN_PATH, label: t("admin.products.back", { name: product.name }) } : null;
    return (
      <SiteBar as="header" wide band={back ? <ProductBand {...back} /> : undefined}>
        {wordmark}
        <div className="menu-bar ml-auto">
          <nav aria-label={t("header.account")} className="flex items-center gap-1">
            {links(pageLinks, false)}
          </nav>
          {admin ? <SwitchLink {...switchTo} inBar /> : null}
          <SignOutButton label={t("home.signOut")} inBar apart={admin ? undefined : true} />
        </div>
        <div className="menu-drawer-slot ml-auto">
          <MenuDrawer
            label={t("header.menu")}
            closeLabel={t("header.closeMenu")}
            heading={<span className="font-display text-wordmark text-teal uppercase">{t("brand.name")}</span>}
            foot={
              <>
                {admin ? <SwitchLink {...switchTo} /> : null}
                <SignOutButton label={t("home.signOut")} />
              </>
            }
          >
            {back ? (
              <>
                <ProductBackLink {...back} />
                <div aria-hidden="true" className="my-1 border-t border-divider" />
              </>
            ) : null}
            <nav aria-label={t("header.account")} className="flex flex-col gap-1">
              {links(pageLinks, true)}
            </nav>
          </MenuDrawer>
        </div>
        <MenuScript />
      </SiteBar>
    );
  }
  // Signed out (issue 98): the signed-in header's bar and drawer, holding the product links, then Sign in as `account` sets it.
  // The bar shows from 1024px, so a pane page's `wideOnly` takes Sign in out of the drawer's foot alone.
  const publicLinks = productLinks(false, false, (await findSeason()) !== null);
  return (
    <SiteBar as="header">
      {wordmark}
      <div className="menu-bar ml-auto">
        <nav aria-label={t("header.account")} className="flex items-center gap-1">
          {links(publicLinks, false)}
        </nav>
        {account === "none" ? null : signIn}
      </div>
      <div className="menu-drawer-slot ml-auto">
        <MenuDrawer
          label={t("header.menu")}
          closeLabel={t("header.closeMenu")}
          heading={<span className="font-display text-wordmark text-teal uppercase">{t("brand.name")}</span>}
          foot={account === "none" || wideOnly ? null : signIn}
        >
          <nav aria-label={t("header.account")} className="flex flex-col gap-1">
            {links(publicLinks, true)}
          </nav>
        </MenuDrawer>
      </div>
      <MenuScript />
    </SiteBar>
  );
}
