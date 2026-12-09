import type { ReactNode } from "react";

/**
 * A section's title line (issue 322): a paragraph in the display face and teal, not a heading element. The one home for the
 * Supper Club page's every-week card title and each dish's name in `DishRows`.
 */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="font-display text-section text-teal">{children}</p>;
}
