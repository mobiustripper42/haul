import type { ReactElement } from "react";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Hint } from "../components/ui/hint";
import { getTranslator } from "./language";

/**
 * The card a sales page draws in place for a member who already holds its product (issue 267): the title, "Nothing was
 * charged." only with the Pay mark (`fromPay`, which a refused Pay carries), and one link onward. The Supper Club and the CSA
 * both draw it, each with its own words and link; on /csa it carries the buy card's `id`, so the landing's `#buy` finds it.
 * Async because it translates the nothing-charged line itself; called inline, `await AlreadyCard(...)`, as `JoinPage` is.
 */
export async function AlreadyCard({
  title,
  href,
  label,
  fromPay,
  id,
}: {
  title: string;
  href: string;
  label: string;
  fromPay: boolean;
  id?: string;
}): Promise<ReactElement> {
  const t = await getTranslator();
  return (
    <Card width="pane" id={id}>
      <p className="font-display text-heading text-teal">{title}</p>
      {fromPay && <Hint>{t("supperClub.already.nothing")}</Hint>}
      <div className="flex">
        <Button kind="primary" href={href}>
          {label}
        </Button>
      </div>
    </Card>
  );
}
