-- 20261205184158_menu_dishes.sql — menu_dishes
-- Applied in filename order by db/migrate.ts (DEC-013).

-- Issue 321: a menu is one dish of each kind, with a different dish for a later meal only where that meal gets something
-- else. Production has no menus to convert, and `haul_dev`'s reload from `db:seed:menus`, so `menu_texts` is dropped with
-- its rows. See DEC-070.
--
-- The position rule: a meal is an option of the option type marked `menu_texts`, and the FIRST meal by `options.position`
-- owns the dish; every later meal takes a swap, keyed by its option id. Changing the meals' positions by SQL would quietly
-- hand every dish to the other meal and every swap to this one: swap them back, and know that a menu email sent in between
-- is not repaired. The same rule is in `menuOptions`' doc comment (src/menus.ts).

-- The kinds of dish: configuration edited by SQL (DEC-007), shared by every product. No rows from the migration: the
-- supper-club seed inserts Protein Main 1, Grain or Bread 2, Vegetable Side 3, Salad 4, Soup or Stew 5, and production takes
-- the same five by a hand-run insert (docs/RUNBOOK.md, The January cutover).
create table dish_kinds (
  id uuid primary key default gen_random_uuid(),
  name nonblank_text not null unique,
  position integer not null unique
);

-- A menu's dish for a kind: the first meal's, and every meal's unless swapped. A blank dish is no row.
create table menu_dishes (
  menu_id uuid not null references menus (id),
  kind_id uuid not null references dish_kinds (id),
  name nonblank_text not null,
  primary key (menu_id, kind_id)
);

-- A later meal that gets something else for that kind; most kinds have none.
create table menu_swaps (
  menu_id uuid not null,
  kind_id uuid not null,
  option_id uuid not null references options (id),
  name nonblank_text not null,
  primary key (menu_id, kind_id, option_id),
  foreign key (menu_id, kind_id) references menu_dishes (menu_id, kind_id)
);

drop table menu_texts;

create trigger audit after insert or update or delete on dish_kinds
  for each row execute function audit_row();
create trigger audit after insert or update or delete on menu_dishes
  for each row execute function audit_row();
create trigger audit after insert or update or delete on menu_swaps
  for each row execute function audit_row();
