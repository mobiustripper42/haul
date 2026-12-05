// Issue 140, AC4 and AC5: the menu form, `MenuForm` rendered through react-dom/server with a state and a stand-in
// for the words the page translates, as app/admin/members-list.test.ts renders MembersList. The state is what
// `useActionState` starts from, so a render with errors set is the form after a failed save. Which kinds and meals the
// page gives it, in which words, is the pages' (./new/page.test.ts, ./[menu]/page.test.ts); what a save checks is
// checkMenu's (src/menus.test.ts) and what the actions return is ./actions.test.ts's. Issue 321: a block per kind, the
// dish field labelled with the first meal's name and a swap field for each later meal; a fault shows on its own field,
// linked to it by aria-describedby. The stand-in words are not the catalog's: which line shows is the choice checked.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SEPARATOR } from "@core/member-list.js";
import type { DishKind, MenuErrors } from "@core/menus.js";
import type { ProductOption } from "@core/products.js";
import { fill } from "../../fill";
import { attributesOf, escapeRegExp, inOrder, screenMarkup, textsOf } from "../../screen-test-helpers";
import { MenuForm, type MenuFormText } from "./menu-form";
import { dishField, MENU_NAME_FIELD, swapField, type MenuFormState } from "./shared";

const TEXT: MenuFormText = {
  name: "Title",
  nameHelp: "What members see",
  dishesIntro: "Dishes are {first}'s; {other} only where different",
  dishNumber: "No. {n}/{count}",
  swapLabel: "{meal} instead",
  swapHelp: "Blank when {meal} matches",
  save: "Keep it",
  errors: { nameRequired: "Name it", nameTooLong: "Shorter name", noDishes: "One dish at least", dishTooLong: "Shorter dish", swapNoDish: "Needs a {first} dish" },
};

const PROTEIN: DishKind = { id: "kind-protein", name: "Protein Main", position: 1 };
const GRAIN: DishKind = { id: "kind-grain", name: "Grain or Bread", position: 2 };
const KINDS = [PROTEIN, GRAIN];

const STANDARD: ProductOption = { id: "option-standard", name: "Standard", priceCents: 0, position: 1 };
const VEGAN: ProductOption = { id: "option-vegan", name: "Vegan", priceCents: 0, position: 2 };
const SPICY: ProductOption = { id: "option-spicy", name: "Spicy", priceCents: 0, position: 3 };
const MEALS = { first: STANDARD, later: [VEGAN] };

const NO_FAULT: MenuErrors = { dishes: {}, swaps: {} };

const state = (over: Partial<MenuFormState> = {}): MenuFormState => ({ name: "", dishes: {}, swaps: {}, errors: null, ...over });

const action = async (previous: MenuFormState): Promise<MenuFormState> => previous;

const render = (formState: MenuFormState, assigned?: { line: string; help: string }, meals: { first: ProductOption; later: ProductOption[] } = MEALS) =>
  renderToStaticMarkup(createElement(MenuForm, { action, state: formState, kinds: KINDS, meals, text: TEXT, ...(assigned ? { assigned } : {}) }));

/** Each input: its name and the value it holds. */
const inputs = (html: string): { name: string; value: string }[] =>
  attributesOf(html, "input").map((input) => ({ name: input.name ?? "", value: input.value ?? "" }));

const inputNamed = (html: string, name: string) => attributesOf(html, "input").find((input) => input.name === name);

/** The words of the label for the input posting as `name`. */
const labelOf = (html: string, name: string): string => {
  const id = inputNamed(html, name)?.id ?? "no id";
  return textsOf(screenMarkup(html).match(new RegExp(`<label\\b[^>]*\\bfor="${escapeRegExp(id)}"[^>]*>([\\s\\S]*?)</label>`))?.[1] ?? "").join(" ");
};

/** The words of each element the input posting as `name` names in its aria-describedby, in order. */
const describedBy = (html: string, name: string): string[] =>
  (inputNamed(html, name)?.["aria-describedby"] ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => textsOf(screenMarkup(html).match(new RegExp(`<(\\w+)\\b[^>]*\\bid="${escapeRegExp(id)}"[^>]*>([\\s\\S]*?)</\\1>`))?.[2] ?? "").join(" "));

/** Whether the input posting as `name` is marked invalid. */
const invalid = (html: string, name: string): boolean => inputNamed(html, name)?.["aria-invalid"] === "true";

const ERROR_WORDS = [TEXT.errors.nameRequired, TEXT.errors.nameTooLong, TEXT.errors.noDishes, TEXT.errors.dishTooLong, fill(TEXT.errors.swapNoDish, { first: "Standard" })];

describe("AC1 (issue 321) — a block per kind", () => {
  it("AC1 (issue 321): one block per kind, in the order given, each numbered of the count and named by its kind", () => {
    const wanted = [fill(TEXT.dishNumber, { n: "1", count: "2" }), "Protein Main", fill(TEXT.dishNumber, { n: "2", count: "2" }), "Grain or Bread"];
    expect(inOrder(render(state()), wanted)).toEqual(wanted);
  });

  it("AC1 (issue 321): the name posts as MENU_NAME_FIELD, then each kind's dish as dishField and its swap for the second meal as swapField, in kind order", () => {
    expect(inputs(render(state())).map((input) => input.name)).toEqual([
      MENU_NAME_FIELD,
      dishField(PROTEIN.id),
      swapField(PROTEIN.id, VEGAN.id),
      dishField(GRAIN.id),
      swapField(GRAIN.id, VEGAN.id),
    ]);
  });

  it("AC1 (issue 321): a dish field is labelled with the first meal's name, and a swap field's label and help name its own meal", () => {
    const html = render(state());
    expect(labelOf(html, dishField(PROTEIN.id))).toBe("Standard");
    expect(labelOf(html, swapField(PROTEIN.id, VEGAN.id))).toBe(fill(TEXT.swapLabel, { meal: "Vegan" }));
    expect(describedBy(html, swapField(PROTEIN.id, VEGAN.id))).toContain(fill(TEXT.swapHelp, { meal: "Vegan" }));
  });

  it("AC1 (issue 321): the intro names the first meal and the later ones", () => {
    expect(textsOf(render(state()))).toContain(fill(TEXT.dishesIntro, { first: "Standard", other: "Vegan" }));
  });

  it("AC4: the fields hold what the state holds, as typed", () => {
    const html = render(state({ name: "  Autumn harvest ", dishes: { [PROTEIN.id]: "Squash soup  ", [GRAIN.id]: "" }, swaps: { [PROTEIN.id]: { [VEGAN.id]: " Lentil soup" } } }));
    expect(inputs(html)).toEqual([
      { name: MENU_NAME_FIELD, value: "  Autumn harvest " },
      { name: dishField(PROTEIN.id), value: "Squash soup  " },
      { name: swapField(PROTEIN.id, VEGAN.id), value: " Lentil soup" },
      { name: dishField(GRAIN.id), value: "" },
      { name: swapField(GRAIN.id, VEGAN.id), value: "" },
    ]);
  });

  it("AC4: with no errors in the state, no field is marked invalid and no error shows", () => {
    const html = render(state({ errors: null }));
    expect(inputs(html).filter((input) => invalid(html, input.name))).toEqual([]);
    expect(textsOf(html).filter((text) => ERROR_WORDS.includes(text))).toEqual([]);
  });
});

describe("AC9 (issue 321) — a third meal", () => {
  it("AC9 (issue 321): each block gets a swap field for each later meal, in position order, each labelled with its meal, and the intro names both later meals", () => {
    const html = render(state(), undefined, { first: STANDARD, later: [VEGAN, SPICY] });
    expect(inputs(html).map((input) => input.name)).toEqual([
      MENU_NAME_FIELD,
      dishField(PROTEIN.id),
      swapField(PROTEIN.id, VEGAN.id),
      swapField(PROTEIN.id, SPICY.id),
      dishField(GRAIN.id),
      swapField(GRAIN.id, VEGAN.id),
      swapField(GRAIN.id, SPICY.id),
    ]);
    expect(labelOf(html, swapField(GRAIN.id, SPICY.id))).toBe(fill(TEXT.swapLabel, { meal: "Spicy" }));
    expect(textsOf(html)).toContain(fill(TEXT.dishesIntro, { first: "Standard", other: ["Vegan", "Spicy"].join(SEPARATOR) }));
  });
});

// Issue 321, AC3: a failed save shows each fault on its own field, linked by aria-describedby and marked aria-invalid,
// with everything typed kept. Which line a fault shows is the choice checked, read from the stand-in words.
describe("AC3 (issue 321) — a failed save", () => {
  it.each([
    ["required", TEXT.errors.nameRequired],
    ["tooLong", TEXT.errors.nameTooLong],
  ] as const)("AC3 (issue 321): a name that is %s shows its line on the name field, and no other field is at fault", (fault, words) => {
    const html = render(state({ name: "", errors: { ...NO_FAULT, name: fault } }));
    expect(invalid(html, MENU_NAME_FIELD)).toBe(true);
    expect(describedBy(html, MENU_NAME_FIELD)).toContain(words);
    expect(inputs(html).filter((input) => input.name !== MENU_NAME_FIELD && invalid(html, input.name))).toEqual([]);
  });

  it("AC3 (issue 321): a dish too long shows dishTooLong on that dish's field, and the other dish is not at fault", () => {
    const html = render(state({ dishes: { [PROTEIN.id]: "a".repeat(101) }, errors: { dishes: { [PROTEIN.id]: "tooLong" }, swaps: {} } }));
    expect(invalid(html, dishField(PROTEIN.id))).toBe(true);
    expect(describedBy(html, dishField(PROTEIN.id))).toContain(TEXT.errors.dishTooLong);
    expect(invalid(html, dishField(GRAIN.id))).toBe(false);
  });

  it("AC3 (issue 321): a swap too long shows dishTooLong on that swap's field, not on its dish's", () => {
    const html = render(state({ errors: { dishes: {}, swaps: { [GRAIN.id]: { [VEGAN.id]: "tooLong" } } } }));
    expect(invalid(html, swapField(GRAIN.id, VEGAN.id))).toBe(true);
    expect(describedBy(html, swapField(GRAIN.id, VEGAN.id))).toContain(TEXT.errors.dishTooLong);
    expect(invalid(html, dishField(GRAIN.id))).toBe(false);
  });

  it("AC3 (issue 321): a swap on a blank dish shows swapNoDish, naming the first meal, on that swap's field", () => {
    const html = render(state({ swaps: { [GRAIN.id]: { [VEGAN.id]: "Corn bread" } }, errors: { dishes: {}, swaps: { [GRAIN.id]: { [VEGAN.id]: "noDish" } } } }));
    expect(invalid(html, swapField(GRAIN.id, VEGAN.id))).toBe(true);
    expect(describedBy(html, swapField(GRAIN.id, VEGAN.id))).toContain(fill(TEXT.errors.swapNoDish, { first: "Standard" }));
    expect(describedBy(html, swapField(GRAIN.id, VEGAN.id))).not.toContain(TEXT.errors.dishTooLong);
  });

  it("AC3 (issue 321): a menu with no dish shows noDishes after the intro and before the first block; with no such fault it does not show", () => {
    const intro = fill(TEXT.dishesIntro, { first: "Standard", other: "Vegan" });
    const wanted = [intro, TEXT.errors.noDishes, "Protein Main"];
    expect(inOrder(render(state({ errors: { ...NO_FAULT, menu: "noDishes" } })), wanted)).toEqual(wanted);
    expect(textsOf(render(state({ errors: { ...NO_FAULT, name: "required" } })))).not.toContain(TEXT.errors.noDishes);
  });

  it("AC3 (issue 321): everything typed is kept beside the faults", () => {
    const html = render(
      state({
        name: " Autumn ",
        dishes: { [PROTEIN.id]: "a".repeat(101), [GRAIN.id]: "" },
        swaps: { [GRAIN.id]: { [VEGAN.id]: " Corn bread " } },
        errors: { dishes: { [PROTEIN.id]: "tooLong" }, swaps: { [GRAIN.id]: { [VEGAN.id]: "noDish" } } },
      }),
    );
    expect(inputs(html).map((input) => input.value)).toEqual([" Autumn ", "a".repeat(101), "", "", " Corn bread "]);
  });
});

describe("AC5 — the editor's Assigned line", () => {
  it("AC5: given one, the Assigned line and its help sit after the fields and before Save", () => {
    const html = render(state(), { line: "On two weeks", help: "Assign under Weeks" });
    const wanted = ["Grain or Bread", "On two weeks", "Assign under Weeks", TEXT.save];
    expect(inOrder(html, wanted)).toEqual(wanted);
    expect(html.lastIndexOf("<input")).toBeLessThan(html.indexOf("On two weeks"));
  });

  it("AC5: New menu, given none, shows neither", () => {
    const texts = textsOf(render(state()));
    expect(texts).not.toContain("On two weeks");
    expect(texts).not.toContain("Assign under Weeks");
  });
});
