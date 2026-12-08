import type { ReactElement, ReactNode } from "react";
import type { Translator } from "@core/i18n.js";
import { BoldValue } from "../../components/ui/bold-value";
import { Eyebrow } from "../../components/ui/eyebrow";

/** Issue 290: a product card's label, the product's name uppercased in a muted `Eyebrow`: the Supper Club card's and the share card's one home. */
export function ProductEyebrow({ name }: { name: string }): ReactElement {
  return <Eyebrow tone="muted">{name.toUpperCase()}</Eyebrow>;
}

/**
 * Issue 290: a week row's product line, "{product} · {meal}" with the product bold (`account.weeks.productLine` through
 * `BoldValue`); the product's name alone, bold, with no meal, an empty meal being no meal.
 */
export function productLine(t: Translator, product: string, meal?: string): ReactNode {
  if (meal === undefined || meal === "") return <BoldValue line={(value) => value} value={product} />;
  return <BoldValue line={(value) => t("account.weeks.productLine", { product: value, meal })} value={product} />;
}
