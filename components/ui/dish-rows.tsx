import { Badge } from "./badge";
import { Eyebrow } from "./eyebrow";
import { ListRow } from "./list-row";
import { SectionTitle } from "./section-title";

/**
 * The sample week's rows (issue 322): one block per kind of dish, a hairline above each, the kind as a teal eyebrow, then the
 * row's dishes. A dish is an optional mark (a `menu` Badge), its name as a section title and, when it has one, its description,
 * muted. From 1024px the kind sits left of the dishes and two dishes sit side by side; below it they stack.
 */
export function DishRows({ rows }: { rows: { kind: string; dishes: { mark?: string; name: string; description?: string }[] }[] }) {
  return (
    <ul className="flex flex-col">
      {rows.map((row, index) => (
        <ListRow key={index} className="flex flex-col gap-2 first:border-t first:pt-4 lg:flex-row lg:gap-6">
          <div className="lg:w-32 lg:flex-none">
            <Eyebrow tone="teal">{row.kind}</Eyebrow>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 lg:flex-row">
            {row.dishes.map((dish, dishIndex) => (
              <div key={dishIndex} className="flex min-w-0 flex-1 flex-col gap-1">
                {dish.mark !== undefined && (
                  <span>
                    <Badge kind="menu">{dish.mark}</Badge>
                  </span>
                )}
                <SectionTitle>{dish.name}</SectionTitle>
                {dish.description !== undefined && <p className="text-ink-muted">{dish.description}</p>}
              </div>
            ))}
          </div>
        </ListRow>
      ))}
    </ul>
  );
}
