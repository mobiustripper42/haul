// Issue 291: the band under a product page's bar, naming the product and leading back to the product list, and the link it
// holds, which the drawer puts first.
import type { ReactNode } from "react";
import { BAR_ROW } from "./site-bar";
import { Button } from "./button";

/** The product's name as a back link to `href`, `label` its accessible name: the one link the band and the drawer share. */
export function ProductBackLink({ name, href, label }: { name: string; href: string; label: string }): ReactNode {
  return (
    <Button kind="menu" back href={href} label={label}>
      {name}
    </Button>
  );
}

/**
 * The band under a product page's bar, inside `<header>`, at every width: a sage-soft strip, a hairline above, 44px tall, the
 * bar's width and gutter, holding `ProductBackLink`, its chevron at the gutter (`.btn-menu.back-link` in `app/globals.css`).
 */
export function ProductBand({ name, href, label }: { name: string; href: string; label: string }): ReactNode {
  return (
    <div className="border-t border-divider bg-sage-soft">
      <div className={`${BAR_ROW} min-h-touch`}>
        <div className="-ml-1 flex">
          <ProductBackLink name={name} href={href} label={label} />
        </div>
      </div>
    </div>
  );
}
