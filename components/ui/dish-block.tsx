import type { ReactNode } from "react";
import { Eyebrow } from "./eyebrow";
import { SectionTitle } from "./section-title";

/**
 * One kind's block in the menu editor (issue 321): the grey `surface-alt` fill of `PricePanel`, which has no slot for fields,
 * headed by its number as a teal eyebrow ("Dish 1 of 5", set in capitals here, as `Eyebrow` expects an uppercase string) and the kind in the section style, then the fields it is given.
 * The fields stack below `lg` and sit side by side from it, each taking an equal share; a caller's field is a block that
 * holds its own `min-w-0 flex-1`.
 */
export function DishBlock({ number, kind, children }: { number: string; kind: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-md bg-surface-alt p-4">
      <div className="flex flex-col gap-1">
        <span className="uppercase">
          <Eyebrow tone="teal">{number}</Eyebrow>
        </span>
        <SectionTitle>{kind}</SectionTitle>
      </div>
      <div className="flex flex-col gap-4 lg:flex-row">{children}</div>
    </div>
  );
}
