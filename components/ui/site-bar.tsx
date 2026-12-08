import type { ReactNode } from "react";

const row = (width: "max-w-page" | "max-w-bar") => `mx-auto flex ${width} flex-wrap items-center justify-between gap-3 px-4`;
const INNER = row("max-w-page");
const WIDE = row("max-w-bar");

/** The signed-in header's row, without its vertical padding: the width and gutter `ProductBand` takes (issue 291). */
export const BAR_ROW = WIDE;

/**
 * The bar the header and the footer share (issue 97): a `<header>` or `<footer>` on `surface` with a
 * `divider` border on its inner edge, and a row inside it. The footer sits at the bottom of a short page.
 * `wide` runs the header's row at `max-w-bar` in place of the page's width (issue 159): only the signed-in
 * header passes it, so its five links, Admin and Sign out fit beside the farm's name at 1024px. `band` (issue 291) is a strip
 * under the row, inside the `<header>`: a product page's band naming its product.
 */
export function SiteBar({ as, wide, band, children }: { as: "header" | "footer"; wide?: boolean; band?: ReactNode; children: ReactNode }) {
  if (as === "footer") {
    return (
      <footer className="mt-auto border-t border-divider bg-surface">
        <div className={`${INNER} py-5`}>{children}</div>
      </footer>
    );
  }
  return (
    <header className="border-b border-divider bg-surface">
      <div className={`${wide ? WIDE : INNER} py-3`}>{children}</div>
      {band}
    </header>
  );
}
