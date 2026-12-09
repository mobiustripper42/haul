import type { ReactNode } from "react";

/**
 * The uppercase label line: `teal` inside a panel, `muted` above a page's title. Callers pass uppercase text; `uppercase` draws
 * text that must stay as typed in capitals, such as a product's name (issue 292).
 */
export function Eyebrow({ tone, uppercase = false, children }: { tone: "teal" | "muted"; uppercase?: boolean; children: ReactNode }) {
  return <span className={`block text-label ${tone === "teal" ? "text-teal" : "text-teal-muted"}${uppercase ? " uppercase" : ""}`}>{children}</span>;
}
