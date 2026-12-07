import type { Translator } from "@core/i18n.js";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Hint } from "../../components/ui/hint";
import { Notice } from "../../components/ui/notice";
import { FARM_SITE_URL } from "./paths";

/**
 * What stands in the buy card's place when the held spots reach the cap, on the Supper Club page and on /csa: each gives
 * its own `title` and `body`. The notice, text from the page, shows only when it is given one (the Supper Club's, when a
 * signup was refused on the way here); the "Questions?" line only when the farm has an email set. `id` makes the card an
 * anchor a landing can end in.
 */
export function SoldOutCard({
  t,
  title,
  body,
  notice,
  email,
  id,
}: {
  t: Translator;
  title: string;
  body: string;
  notice?: string;
  email: string | undefined;
  id?: string;
}) {
  return (
    <Card width="fill" id={id}>
      {notice !== undefined && <Notice icon="alert">{notice}</Notice>}
      <p className="font-display text-heading text-teal">{title}</p>
      <p>{body}</p>
      {email && <Hint>{t("supperClub.soldOut.contact", { email })}</Hint>}
      <Button kind="secondary" href={FARM_SITE_URL}>
        {t("supperClub.done.back")}
      </Button>
    </Card>
  );
}
