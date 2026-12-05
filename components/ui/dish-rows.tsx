import { Badge } from "./badge";
import { Eyebrow } from "./eyebrow";
import { ListRow } from "./list-row";
import { SectionTitle } from "./section-title";

/**
 * The sample week's rows (issue 322): one block per kind of dish, a hairline above each, the kind as a teal eyebrow, then the
 * row's dishes. A dish is an optional mark (a `menu` Badge), its name as a section title and, when it has one, its description,
 * muted. The row wraps by its own width, not the screen's, as the mockup does: the kind is a 160px block, the dishes take the rest
 * from 280px and each dish from 260px, so in a narrow column the kind sits above its dishes and two dishes stack, and in a wide
 * one the kind sits left and two dishes sit side by side.
 */
export function DishRows({ rows }: { rows: { kind: string; dishes: { mark?: string; name: string; description?: string }[] }[] }) {
  return (
    <ul className="flex flex-col">
      {rows.map((row, index) => (
        <ListRow key={index} className="flex flex-wrap gap-x-5 gap-y-1 first:border-t first:pt-4">
          <div className="shrink-0 basis-40">
            <Eyebrow tone="teal">{row.kind}</Eyebrow>
          </div>
          <div className="flex min-w-0 flex-1 basis-70 flex-wrap gap-x-8 gap-y-3">
            {row.dishes.map((dish, dishIndex) => (
              <div key={dishIndex} className="flex min-w-0 flex-1 basis-65 flex-col gap-1">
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
