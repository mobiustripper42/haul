import type { ReactNode } from "react";

/**
 * Issue 292: a label-and-value grid (DEC-024): a `<dl>`, each `dt` in the label style, each `dd` semibold and wrapping anywhere.
 * Two columns from 640px and one below; `columns="two"` keeps two at every width, as the signup and share boxes have them.
 */
export function DetailList({ items, columns = "responsive" }: { items: { label: string; value: ReactNode }[]; columns?: "responsive" | "two" }): ReactNode {
  return (
    <dl className={`grid gap-x-5 gap-y-4 ${columns === "two" ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <dt className="text-label text-teal-muted uppercase">{item.label}</dt>
          <dd className="font-semibold wrap-anywhere">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
