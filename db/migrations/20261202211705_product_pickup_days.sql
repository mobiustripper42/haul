-- 20261202211705_product_pickup_days.sql — product_pickup_days
-- Applied in filename order by db/migrate.ts (DEC-013).

-- Issue 283 (DEC-065): a product's ordinary pickup days, as whole day counts from its week's Sunday, the week's label (DEC-031):
-- 0 is that Sunday, 1 the Monday after, -3 the Thursday before. They default to 0 and 1, so the Supper Club's row is right the
-- moment this runs. No check holds the numbers: the developer writes them (DEC-007). `products` already carries the audit trigger.
alter table products
  add column pickup_first_offset smallint not null default 0,
  add column pickup_last_offset smallint not null default 1;

comment on column products.pickup_first_offset is 'The first pickup day, in days from the week''s Sunday: 0 is that Sunday, -3 the Thursday before.';
comment on column products.pickup_last_offset is 'The last pickup day, in days from the week''s Sunday: 1 is the Monday after, -3 the Thursday before.';
