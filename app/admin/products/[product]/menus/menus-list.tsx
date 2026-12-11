"use client";

// Issue 140: the library's search box and rows.
import { useState } from "react";
import { filterMenus, menuLine, type Menu } from "@core/menus.js";
import { Button } from "../../../../../components/ui/button";
import { Hint } from "../../../../../components/ui/hint";
import { ListRow } from "../../../../../components/ui/list-row";
import { SearchField } from "../../../../../components/ui/search-field";
import { TextLink } from "../../../../../components/ui/text-link";
import { fill } from "../../../../fill";
import { adminMenuPath, duplicateMenuPath } from "../../../../paths";

/** The words the page translates for the list. `noMatch` holds `{q}`, filled here as the admin types. */
export type MenusListText = { search: string; searchPlaceholder: string; noMatch: string; duplicate: string };

const SEARCH_ID = "menus-search";

/**
 * The library's search box and one row per menu: its name, its dishes on one line (`menuLine`), the weeks it is on, and
 * Duplicate. The name opens the menu's editor. Search runs here, in the browser, over every menu the page sent (`filterMenus`); nothing about it is
 * in the URL. `menus` is in the order shown, `assigned` the "Assigned to …" line by menu id, and `query` what the box
 * opens holding.
 */
export function MenusList({
  menus,
  assigned,
  text,
  query: opening = "",
  productId,
}: {
  menus: Menu[];
  assigned: Record<string, string>;
  text: MenusListText;
  query?: string;
  /** The product whose Menus the name's link and Duplicate go under (issue 291). */
  productId: string;
}) {
  const [query, setQuery] = useState(opening);
  const shown = filterMenus(menus, query);
  return (
    <>
      <SearchField id={SEARCH_ID} label={text.search} placeholder={text.searchPlaceholder} value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="flex flex-col">
        {shown.map((menu) => {
          const line = menuLine(menu);
          return (
            <ListRow key={menu.id} className="flex flex-wrap items-start gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
                <span className="font-semibold">
                  <TextLink href={adminMenuPath(productId, menu.id)}>{menu.name}</TextLink>
                </span>
                {line !== "" && <Hint>{line}</Hint>}
                <Hint>{assigned[menu.id] ?? ""}</Hint>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 lg:ml-auto">
                <Button kind="quiet" href={duplicateMenuPath(productId, menu.id)}>
                  {text.duplicate}
                </Button>
              </div>
            </ListRow>
          );
        })}
      </ul>
      {shown.length === 0 && <Hint>{fill(text.noMatch, { q: query })}</Hint>}
    </>
  );
}
