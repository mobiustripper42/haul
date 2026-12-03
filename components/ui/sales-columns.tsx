import type { ReactElement, ReactNode } from "react";
import { Shell } from "./shell";

/**
 * A sales page's two columns, the one home for the Supper Club page's frame and /csa's: the `Shell` (`page`, or `pane` when
 * `pane` is true), holding the left section and then the right. A pane hides the left column below `lg`. Called inline,
 * `SalesColumns({ ... })`, as `TwoColumns` is, so `findAll` still reaches the `Shell` and the sections.
 */
export function SalesColumns({ pane, left, children }: { pane: boolean; left: ReactNode; children: ReactNode }): ReactElement {
  return (
    <Shell width={pane ? "pane" : "page"}>
      <section className={`flex min-w-0 flex-1 flex-col gap-5${pane ? " wide-only" : ""}`}>{left}</section>
      <section className="min-w-0 flex-1">{children}</section>
    </Shell>
  );
}
