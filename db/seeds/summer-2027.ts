/**
 * The `summer-2027` seed (issue 284): the Summer 2027 season as one product charged once up front
 * (DEC-064), its one option type and its two options. Each row is upserted on its unique name and
 * puts back only the columns it names, so an `id` survives a second run, as in the Supper Club's seed.
 *
 * The values are settings, changed here or with SQL (DEC-007). The prices, cap and dates are Eric's
 * (issue 282); the rest are made up at his word. Pickup is Tuesday, written as the two day counts
 * from the Sunday that names the week (DEC-065): June 1, 2027 is a Tuesday, two days after Sunday,
 * May 30. Every season column is named, so nothing rests on a column's default.
 *
 * The name is here, not beside the Supper Club's in the core: no page or run reaches for it (DEC-064),
 * and the seed and the production guard in `db/seed.ts` share one spelling.
 */
import type { Client } from "../../src/adapters/pg-connect.js";

export const SUMMER_CSA_2027_PRODUCT_NAME = "Summer CSA 2027";

/** Issue 292: exported for the `season-now` seed, which copies these settings but for the name and the two dates. */
export const PRODUCT = {
  name: SUMMER_CSA_2027_PRODUCT_NAME,
  cap: 300,
  billing: "prepaid",
  firstPickupDate: "2027-06-01",
  lastPickupDate: "2027-10-31",
  cutoffWeekday: 1,
  cutoffTime: "24:00",
  pickupFirstOffset: 2,
  pickupLastOffset: 2,
  // On sale from the moment the row exists (`salesState` in src/products.ts).
  salesOpen: null,
  salesClose: null,
};

export const OPTION_TYPE = {
  name: "Share size",
  position: 1,
  menuTexts: false,
  options: [
    { name: "Full share", priceCents: 79500, position: 1 },
    { name: "Half share", priceCents: 39500, position: 2 },
  ],
};

export async function seed(db: Client): Promise<void> {
  await writeSeason(db, PRODUCT);
}

/**
 * Issue 292: the season's product (upserted on its name) with `OPTION_TYPE` and its options, and its id. The `summer-2027` seed
 * writes `PRODUCT`; the `season-now` seed writes it with a name and two dates of its own.
 */
export async function writeSeason(db: Client, season: typeof PRODUCT): Promise<string> {
  const product = await db.query<{ id: string }>(
    `insert into products (name, cap, billing, first_pickup_date, last_pickup_date, cutoff_weekday, cutoff_time,
                           pickup_first_offset, pickup_last_offset, sales_open, sales_close)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     on conflict (name) do update
       set cap = excluded.cap,
           billing = excluded.billing,
           first_pickup_date = excluded.first_pickup_date,
           last_pickup_date = excluded.last_pickup_date,
           cutoff_weekday = excluded.cutoff_weekday,
           cutoff_time = excluded.cutoff_time,
           pickup_first_offset = excluded.pickup_first_offset,
           pickup_last_offset = excluded.pickup_last_offset,
           sales_open = excluded.sales_open,
           sales_close = excluded.sales_close
     returning id`,
    [
      season.name,
      season.cap,
      season.billing,
      season.firstPickupDate,
      season.lastPickupDate,
      season.cutoffWeekday,
      season.cutoffTime,
      season.pickupFirstOffset,
      season.pickupLastOffset,
      season.salesOpen,
      season.salesClose,
    ],
  );
  const productId = product.rows[0]?.id;
  if (productId === undefined) throw new Error("summer-2027 seed: the product upsert returned no id");

  const type = await db.query<{ id: string }>(
    `insert into option_types (product_id, name, position, menu_texts)
     values ($1, $2, $3, $4)
     on conflict (product_id, name) do update set position = excluded.position, menu_texts = excluded.menu_texts
     returning id`,
    [productId, OPTION_TYPE.name, OPTION_TYPE.position, OPTION_TYPE.menuTexts],
  );
  const typeId = type.rows[0]?.id;
  if (typeId === undefined) throw new Error("summer-2027 seed: the option type upsert returned no id");

  for (const option of OPTION_TYPE.options) {
    await db.query(
      `insert into options (option_type_id, name, price_cents, position)
       values ($1, $2, $3, $4)
       on conflict (option_type_id, name) do update
         set price_cents = excluded.price_cents, position = excluded.position`,
      [typeId, option.name, option.priceCents, option.position],
    );
  }
  return productId;
}
