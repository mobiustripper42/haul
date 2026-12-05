"use client";

// Issue 140: New menu and Edit menu's form. The app's first `useActionState`: a failed save returns the errors with
// everything typed, so nothing is kept in a cookie. Issue 321: a block per kind of dish, its field the first meal's dish
// and one optional swap field for each later meal.
import { useActionState } from "react";
import { SEPARATOR } from "@core/member-list.js";
import type { DishKind, MenuErrors } from "@core/menus.js";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { DishBlock } from "../../../components/ui/dish-block";
import { Field } from "../../../components/ui/field";
import { FieldError } from "../../../components/ui/field-error";
import { Hint } from "../../../components/ui/hint";
import { Input } from "../../../components/ui/input";
import { fill } from "../../fill";
import { dishField, MENU_NAME_FIELD, swapField, type MenuFormState } from "./shared";

/**
 * The words the page translates for the form. `dishesIntro` keeps `{first}` and `{other}`, `dishNumber` `{n}` and
 * `{count}`, `swapLabel` and `swapHelp` `{meal}`, and `errors.swapNoDish` `{first}`.
 */
export type MenuFormText = {
  name: string;
  nameHelp: string;
  dishesIntro: string;
  dishNumber: string;
  swapLabel: string;
  swapHelp: string;
  save: string;
  errors: { nameRequired: string; nameTooLong: string; noDishes: string; dishTooLong: string; swapNoDish: string };
};

type Meal = { id: string; name: string };

const NAME_ID = "menu-name";
const DISHES_ERROR_ID = "menu-dishes-error";

const nameError = (errors: MenuErrors | null, text: MenuFormText): string | null =>
  errors?.name === "required" ? text.errors.nameRequired : errors?.name === "tooLong" ? text.errors.nameTooLong : null;

/**
 * A labelled text field and its fault: the one home for a `Field` holding an `Input`, its `FieldError`, and the
 * `aria-invalid` and `aria-describedby` that link them. `help`, given, is named in `aria-describedby` too.
 */
function TextField({
  id,
  name,
  label,
  help,
  value,
  error,
  describedBy,
}: {
  id: string;
  name: string;
  label: string;
  help?: string;
  value: string;
  error: string | null;
  /** The id of a fault that concerns this field without being its own, named in `aria-describedby` after the field's own. */
  describedBy?: string;
}) {
  const described = [error !== null ? `${id}-error` : null, help !== undefined ? `${id}-help` : null, describedBy ?? null].filter(Boolean).join(" ");
  return (
    <div className="min-w-0 flex-1">
      <Field label={label} htmlFor={id} {...(help !== undefined ? { help } : {})}>
        <Input id={id} name={name} defaultValue={value} aria-invalid={error !== null || undefined} aria-describedby={described === "" ? undefined : described} />
        {error !== null && <FieldError id={`${id}-error`}>{error}</FieldError>}
      </Field>
    </div>
  );
}

/**
 * The menu's name, then one block for each kind in the order given, holding the dish (the first meal's) and a swap for each
 * later meal; on the editor the weeks it is on, and Save. `state` is `useActionState`'s first state and what the fields and
 * errors are drawn from; after a save the action's returned state is, so a failed one shows its errors with everything as
 * typed. `meals` is what `mealRoles` returns, handed down by the page.
 */
export function MenuForm({
  action,
  state: initial,
  kinds,
  meals,
  text,
  assigned,
}: {
  action: (state: MenuFormState, formData: FormData) => Promise<MenuFormState>;
  state: MenuFormState;
  kinds: DishKind[];
  meals: { first: Meal; later: Meal[] };
  text: MenuFormText;
  assigned?: { line: string; help: string };
}) {
  const [state, formAction] = useActionState(action, initial);
  const nameFault = nameError(state.errors, text);
  return (
    <Card width="fill">
      <form action={formAction} className="flex flex-col gap-5">
        <TextField id={NAME_ID} name={MENU_NAME_FIELD} label={text.name} help={text.nameHelp} value={state.name} error={nameFault} />
        <Hint>{fill(text.dishesIntro, { first: meals.first.name, other: meals.later.map((meal) => meal.name).join(SEPARATOR) })}</Hint>
        {state.errors?.menu === "noDishes" && <FieldError id={DISHES_ERROR_ID}>{text.errors.noDishes}</FieldError>}
        {kinds.map((kind, at) => {
          const dishId = `menu-dish-${kind.id}`;
          return (
            <DishBlock key={kind.id} number={fill(text.dishNumber, { n: String(at + 1), count: String(kinds.length) })} kind={kind.name}>
              <TextField
                id={dishId}
                name={dishField(kind.id)}
                label={meals.first.name}
                value={state.dishes[kind.id] ?? ""}
                error={state.errors?.dishes[kind.id] === "tooLong" ? text.errors.dishTooLong : null}
                {...(at === 0 && state.errors?.menu === "noDishes" ? { describedBy: DISHES_ERROR_ID } : {})}
              />
              {meals.later.map((meal) => {
                const fault = state.errors?.swaps[kind.id]?.[meal.id];
                return (
                  <TextField
                    key={meal.id}
                    id={`menu-swap-${kind.id}-${meal.id}`}
                    name={swapField(kind.id, meal.id)}
                    label={fill(text.swapLabel, { meal: meal.name })}
                    help={fill(text.swapHelp, { meal: meal.name })}
                    value={state.swaps[kind.id]?.[meal.id] ?? ""}
                    error={fault === "noDish" ? fill(text.errors.swapNoDish, { first: meals.first.name }) : fault === "tooLong" ? text.errors.dishTooLong : null}
                  />
                );
              })}
            </DishBlock>
          );
        })}
        {assigned && (
          <div className="flex flex-col gap-1">
            <Hint>{assigned.line}</Hint>
            <Hint>{assigned.help}</Hint>
          </div>
        )}
        <div className="flex">
          <Button kind="primary" type="submit">
            {text.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}
