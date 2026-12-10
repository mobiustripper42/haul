---
schema: 1
id: DEC-070
title: "A menu is one dish per kind, with a swap per later meal"
topic: "Data model"
status: "active"
date: "2026-12-05"
ruling: "A menu holds one dish for each kind of dish, which is the first meal's, and a swap keyed by the meal for a later meal only where it differs; kinds are rows, and a dish is a name, not a table."
claims:
  - kind: "spec"
    target: "§7.5"
  - kind: "file"
    target: "db/migrations/20261205184158_menu_dishes.sql"
    note: "dish_kinds, menu_dishes, menu_swaps; drops menu_texts"
  - kind: "file"
    target: "src/menus.ts"
    note: "mealDish: a meal's swap, else the dish; the one rule every reader goes through"
  - kind: "test"
    target: "src/menus.test.ts"
revisit_if: "A dish needs more than a name (a description, allergens, a photo), or Lenny asks to reuse a dish across menus"
---

## DEC-070: A menu is one dish per kind, with a swap per later meal

Issue 321. A menu was a text for each meal. It is now one dish for each kind
(`dish_kinds`: Protein Main, Grain or Bread, Vegetable Side, Salad, Soup or Stew, in the Write-Up's order). The dish is
the first meal's, by `options.position`, of the option type marked `menu_texts`. A later meal that gets something else
has a row in `menu_swaps`, keyed by its option id, so a third meal or a sixth kind is an insert and no code change.
`mealDish` says what a meal gets: its swap, or else the dish.

An `omnivore_name` column was refused: it names one meal, and a third would need a migration. So was a `dishes`
table: a dish is only a name, and gets one when it carries more (see `revisit_if`).

The cost: swapping the meals' positions by SQL would hand every dish to Omnivore and every swap to Herbivore, and an
email sent in between is not repaired. Guarding it would store a meal on each dish, the column again.

Kinds are configuration (DEC-007): the `supper-club` seed loads them, production takes a hand-run insert
(`docs/RUNBOOK.md`). Kind names stay untranslated (DEC-027).
