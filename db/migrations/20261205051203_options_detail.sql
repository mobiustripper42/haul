-- 20261205051203_options_detail.sql — options_detail
-- Applied in filename order by db/migrate.ts (DEC-013).


-- Issue 325: an option's second word ("Vegan", "Non-Vegan"), shown beside its name in a few places. Most options carry
-- none. `options` already carries the audit trigger (DEC-019).
alter table options add column detail nonblank_text;
