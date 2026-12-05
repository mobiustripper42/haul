/**
 * The menu page's table (issue 321): a heading row of one column per meal, in the label style, and one row per kind that has a
 * dish, the kind first and a cell for each meal. A dish both meals get is written in both columns, so a member reads straight
 * down their own. The meals' columns sit side by side at every width, under their headings. Below the `sm` breakpoint (640px,
 * the nearest the app uses to the design's 560px) the kind is its own line over its cells, and the headings have no kind
 * column to line up with; from it the kind sits left of the columns in its own fixed-width column. Not `DataTable`, which below
 * 720px swaps the table for a card per row.
 */
export function MenuTable({ columns, rows }: { columns: string[]; rows: { kind: string; cells: string[] }[] }) {
  return (
    <div className="flex flex-col">
      <div className="flex gap-x-5 border-b border-divider pb-2">
        <span className="hidden shrink-0 sm:block sm:basis-40" />
        <div className="flex min-w-0 flex-1 gap-x-5">
          {columns.map((column, at) => (
            <span key={at} className="min-w-0 flex-1 text-label text-teal uppercase">
              {column}
            </span>
          ))}
        </div>
      </div>
      <ul className="flex flex-col">
        {rows.map((row, at) => (
          <li key={at} className="flex flex-col gap-1 border-b border-divider py-3 last:border-b-0 sm:flex-row sm:gap-x-5">
            <span className="shrink-0 text-small text-ink-muted sm:basis-40">{row.kind}</span>
            <div className="flex min-w-0 flex-1 gap-x-5">
              {row.cells.map((cell, cellAt) => (
                <span key={cellAt} className="min-w-0 flex-1">
                  {cell}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
