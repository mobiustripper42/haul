-- 20261202020920_product_season_fields.sql — product_season_fields
-- Applied in filename order by db/migrate.ts (DEC-013).


-- Issue 282 (DEC-064): the fields that make a product a season. `billing` is the charge type: `weekly` charges each week's picks
-- at the cutoff, `prepaid` charges once up front, on the ledger row for the first pickup week. Existing rows read `weekly`, with no
-- last pickup and no sales window. `sales_open` and `sales_close` are instants, half-open: a product is on sale from `sales_open`
-- up to, not including, `sales_close`. The three checks refuse a wrong row whoever writes it, SQLSTATE 23514. `products` already
-- carries the audit trigger.
alter table products
  add column billing text not null default 'weekly' check (billing in ('weekly', 'prepaid')),
  add column last_pickup_date date,
  add column sales_open timestamptz,
  add column sales_close timestamptz,
  add check (last_pickup_date >= first_pickup_date),
  add check (billing = 'weekly' or last_pickup_date is not null),
  add check (sales_open < sales_close);
