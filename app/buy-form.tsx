// The buy card's form, shared by the Supper Club page and /csa (issue 285): the picker and the account step as one GET
// form. Called inline, `BuyForm({ ... })`, as `MealPickers` is, so `findAll` still reaches the form.
import type { ReactElement } from "react";
import type { MessageKey, Translator } from "@core/i18n.js";
import type { Member } from "@core/members.js";
import type { ProductWithOptions } from "@core/products.js";
import { Button } from "../components/ui/button";
import { ButtonRow } from "../components/ui/button-row";
import { Hint } from "../components/ui/hint";
import { MealPickers } from "./meal-pickers";
import { signedInText } from "./signed-in-line";

/** The account step's legend, "{n}. Your account". */
export function accountLegend(t: Translator, n: number): ReactElement {
  return <p className="font-display text-section text-teal">{t("supperClub.accountLegend", { n })}</p>;
}

/**
 * One GET form: a picker per option type, `hint` under them, the account legend, then the signed-in line for a member (the
 * form goes to `path`, so Enter on a radio keeps the pick and reaches nothing else), or `prompt` and the two `next` submits
 * for a visitor (the form goes to `continuePath`, which keeps the pick through sign-in).
 */
export function BuyForm({
  t,
  product,
  selected,
  member,
  path,
  continuePath,
  priceKey,
  hint,
  prompt,
}: {
  t: Translator;
  product: ProductWithOptions;
  selected: Record<string, string>;
  member: Member | null;
  path: string;
  continuePath: string;
  priceKey?: MessageKey;
  hint: string;
  prompt: string;
}): ReactElement {
  return (
    <form method="get" action={member ? path : continuePath} className="flex flex-col gap-5">
      {MealPickers({ product, selected, t, ...(priceKey === undefined ? {} : { priceKey }) })}
      <Hint>{hint}</Hint>
      {accountLegend(t, product.optionTypes.length + 1)}
      {member ? (
        <p>{signedInText(t, member)}</p>
      ) : (
        <>
          <p>{prompt}</p>
          <ButtonRow>
            <Button kind="primary" type="submit" name="next" value="create-account" loadsPage>
              {t("supperClub.createAccount")}
            </Button>
            <Button kind="secondary" type="submit" name="next" value="sign-in" loadsPage>
              {t("home.signIn")}
            </Button>
          </ButtonRow>
        </>
      )}
    </form>
  );
}
