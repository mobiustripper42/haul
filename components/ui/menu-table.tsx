/**
 * The menu page's table (issue 321): a heading row of one column per meal, in the label style, and one row per kind that has a
 * dish, the kind first and a cell for each meal. A dish both meals get is written in both columns, so a member reads straight
 * down their own. Below the `sm` breakpoint (640px, the nearest the app uses to the design's 560px) the kind sits on its own line over its dishes, one meal's dish to a line; from it the kind
 * sits left of the columns and the headings above them. Not `DataTable`, which below 720px swaps the table for a card per row.
 */
export function MenuTable({ columns, rows }: { columns: string[]; rows: { kind: string; cells: string[] }[] }) {
  return (
    <div className="flex flex-col">
      <div className="hidden gap-x-5 border-b border-divider pb-2 sm:flex">
        <span className="shrink-0 basis-40" />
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
            <span className="shrink-0 basis-40 text-label text-teal uppercase">{row.kind}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:gap-x-5">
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
