"use client";

import { useState, type ReactNode } from "react";
import type { Language } from "@core/i18n.js";
import { filterMembers, mealLabel, nextSort, OPENING_SORT, SHARE_SORT_CHOICES, sortMembers, subscriberName, type MemberRow, type Sort, type SortKey } from "@core/member-list.js";
import { formatPhone } from "@core/phone.js";
import { formatShortDate } from "@core/pickup-week.js";
import { Badge } from "../../../../../components/ui/badge";
import { DataTable, type DataTableColumn } from "../../../../../components/ui/data-table";
import { Field } from "../../../../../components/ui/field";
import { Hint } from "../../../../../components/ui/hint";
import { RowList } from "../../../../../components/ui/row-list";
import { SearchField } from "../../../../../components/ui/search-field";
import { Select } from "../../../../../components/ui/select";
import { TextLink } from "../../../../../components/ui/text-link";
import { MARKER_BADGES } from "../../../../account/week-markers";
import { fill } from "../../../../fill";
import { adminMemberPath } from "../../../../paths";

/**
 * Issue 292: the words the page has translated for a season's list, which a client component cannot get for itself, as
 * `MembersListText` holds the Supper Club's. `noMatch` holds `{q}` and `boughtLine` holds `{size}` and `{date}`, filled here
 * as the admin types. `columns` are the table's column words, and the "Sort by" select's choices (Name, Share, Bought). `paid`
 * is the word on the badge each stacked row carries.
 */
export type ShareHoldersListText = {
  search: string;
  searchPlaceholder: string;
  noMatch: string;
  columns: Record<"name" | "email" | "phone" | "share" | "bought", string>;
  sortBy: string;
  boughtLine: string;
  paid: string;
};

const SORT_BY_ID = "share-holders-sort";
const SEARCH_ID = "share-holders-search";

/**
 * Issue 292: a season's share holders: the search box, the table (from 720px up) and the stacked rows with their "Sort by"
 * select (below it). Search and sort run here, in the browser, as on the Supper Club's list.
 */
export function ShareHoldersList({ rows, text, language, productId }: { rows: MemberRow[]; text: ShareHoldersListText; language: Language; productId: string }): ReactNode {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(OPENING_SORT);
  const shown = sortMembers(filterMembers(rows, query), sort);
  /** The Select's choices, each sorted by the existing sort key it stands for. */
  const sortLabels: Partial<Record<SortKey, string>> = { name: text.columns.name, meal: text.columns.share, joined: text.columns.bought };
  const nameOf = ({ current }: MemberRow) => <TextLink href={adminMemberPath(productId, current.subscriptionId)}>{subscriberName(current)}</TextLink>;
  const badge = MARKER_BADGES.paid;

  const header = (id: keyof ShareHoldersListText["columns"], key?: SortKey): DataTableColumn => ({
    id,
    label: text.columns[id],
    ...(key && {
      sort: {
        direction: sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none",
        onSort: () => setSort(nextSort(sort, key)),
      },
    }),
  });

  return (
    <>
      <SearchField id={SEARCH_ID} label={text.search} placeholder={text.searchPlaceholder} value={query} onChange={(event) => setQuery(event.target.value)} />
      <DataTable
        columns={[header("name", "name"), header("email"), { ...header("phone"), nowrap: true }, header("share", "meal"), header("bought", "joined")]}
        rows={shown.map((person) => ({
          id: person.current.subscriptionId,
          cells: [nameOf(person), person.current.email, formatPhone(person.current.phone), mealLabel(person.current.options), formatShortDate(person.current.joinedDate, language)],
        }))}
      />
      <RowList
        before={
          <Field label={text.sortBy} htmlFor={SORT_BY_ID}>
            <Select
              id={SORT_BY_ID}
              name={SORT_BY_ID}
              value={sort.key}
              options={SHARE_SORT_CHOICES.map((choice) => ({ value: choice.key, label: sortLabels[choice.key] ?? choice.key }))}
              onChange={(event) => {
                const choice = SHARE_SORT_CHOICES.find((candidate) => candidate.key === event.target.value);
                if (choice) setSort(choice);
              }}
            />
          </Field>
        }
        rows={shown.map((person) => ({
          id: person.current.subscriptionId,
          title: nameOf(person),
          badge: <Badge kind={badge.kind}>{text.paid}</Badge>,
          detail: fill(text.boughtLine, { size: mealLabel(person.current.options), date: formatShortDate(person.current.joinedDate, language) }),
          note: [person.current.email, formatPhone(person.current.phone)].filter(Boolean).join(" · "),
        }))}
      />
      {shown.length === 0 && <Hint>{fill(text.noMatch, { q: query })}</Hint>}
    </>
  );
}
