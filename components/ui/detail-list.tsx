import type { ReactNode } from "react";

/**
 * Issue 292: a label-and-value grid (DEC-024): a `<dl>`, two columns from 640px and one below, each `dt` in the label style,
 * each `dd` semibold and wrapping anywhere.
 */
export function DetailList({ items }: { items: { label: string; value: ReactNode }[] }): ReactNode {
  return (
    <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <dt className="text-label text-teal-muted uppercase">{item.label}</dt>
          <dd className="font-semibold wrap-anywhere">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
