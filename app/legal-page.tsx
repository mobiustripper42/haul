// The one layout the Terms, Privacy and Handbook pages share (issues 63, 147). Called inline,
// `return await LegalPage({ ... })`, as `JoinPage` is, because `react-dom/server` cannot render an async
// component written as JSX (`app/site-header.tsx`).
import { type LegalBlock, parseLegalDocument } from "@core/legal-documents.js";
import { BulletList } from "../components/ui/bullet-list";
import { Card } from "../components/ui/card";
import { Heading } from "../components/ui/heading";
import { Hint } from "../components/ui/hint";
import { Shell } from "../components/ui/shell";
import { type Current, SiteHeader } from "./site-header";

function renderBlock(block: LegalBlock, index: number) {
  if (block.kind === "heading") return <Heading key={index} level={2}>{block.text}</Heading>;
  if (block.kind === "list") return <BulletList key={index} items={block.items} />;
  return <p key={index}>{block.text}</p>;
}

/**
 * A document on a page, serving Terms, Privacy and the admin's Handbook: the header with no account link, then one
 * reading-width card holding the title, the `hint` under it when given (Terms and Privacy pass their "Last updated"
 * date; the Handbook none) and the document's blocks in order. `current` is the header's mark for the page, given by
 * the Handbook so an admin sees the Admin interface (issue 147). The title and the text come already translated, from
 * the page's own catalog keys.
 */
export async function LegalPage({ title, text, hint, current }: { title: string; text: string; hint?: string; current?: Current }) {
  // The blocks before the first heading stand on their own; each heading and the blocks up to the next
  // heading are one section group, 8px apart, with the card's 20px gap between groups.
  const opening: LegalBlock[] = [];
  const sections: LegalBlock[][] = [];
  for (const block of parseLegalDocument(text)) {
    if (block.kind === "heading") sections.push([block]);
    else (sections[sections.length - 1] ?? opening).push(block);
  }
  return (
    <>
      {await SiteHeader(current === undefined ? { account: "none" } : { account: "none", current })}
      <Shell>
        <Card width="reading">
          <div className="flex flex-col gap-2">
            <Heading>{title}</Heading>
            {hint !== undefined && <Hint>{hint}</Hint>}
          </div>
          {opening.map(renderBlock)}
          {sections.map((section, index) => (
            <div key={index} className="flex flex-col gap-2">
              {section.map(renderBlock)}
            </div>
          ))}
        </Card>
      </Shell>
    </>
  );
}
