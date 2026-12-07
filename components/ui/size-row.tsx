import type { ReactElement, ReactNode } from "react";
import { Badge, type BadgeKind } from "./badge";

/** Issue 288: a size beside its Badge, in one wrapping row. */
export function SizeRow({ label, kind, children }: { label: string; kind: BadgeKind; children: ReactNode }): ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="font-semibold">{label}</p>
      <Badge kind={kind}>{children}</Badge>
    </div>
  );
}
