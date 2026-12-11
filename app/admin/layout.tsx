import type { ReactNode } from "react";

// Every admin page uses the type scale's compact mode on every screen (issue 373): Lenny and Michael read these pages
// weekly and they hold dense tables and lists, while public and member pages go comfortable off a desktop with a mouse
// (app/globals.css). `contents` keeps the wrapper out of the layout, so each page is still the body's flex child.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="density-compact contents">{children}</div>;
}
