/**
 * The `fall-2026` seed (issue 291): an ended season, so the admin's product list has a Past row to check by hand. Fall CSA 2026
 * is one prepaid product (DEC-064), picked up Tuesdays, November 3 to December 1, 2026, with the Summer season's option type
 * and sizes, and no holders. Each row is upserted on its unique name, as the Summer season's seed does. Local only: it is not in
 * `PRODUCTION_SEEDS` in `db/seed.ts`, so `--production` refuses it.
 *
 * November 3, 2026 is a Tuesday, two days after the Sunday that names the week (DEC-065).
 */
import type { Client } from "../../src/adapters/pg-connect.js";

const FALL_CSA_2026_PRODUCT_NAME = "Fall CSA 2026";

const PRODUCT = {
  name: FALL_CSA_2026_PRODUCT_NAME,
  cap: 150,
  billing: "prepaid",
  firstPickupDate: "2026-11-03",
  lastPickupDate: "2026-12-01",
  cutoffWeekday: 1,
  cutoffTime: "24:00",
  pickupFirstOffset: 2,
  pickupLastOffset: 2,
  salesOpen: null,
  salesClose: null,
};

const OPTION_TYPE = {
  name: "Share size",
  position: 1,
  menuTexts: false,
  options: [
    { name: "Full share", priceCents: 79500, position: 1 },
    { name: "Half share", priceCents: 39500, position: 2 },
  ],
};

export async function seed(db: Client): Promise<void> {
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
      PRODUCT.name,
      PRODUCT.cap,
      PRODUCT.billing,
      PRODUCT.firstPickupDate,
      PRODUCT.lastPickupDate,
      PRODUCT.cutoffWeekday,
      PRODUCT.cutoffTime,
      PRODUCT.pickupFirstOffset,
      PRODUCT.pickupLastOffset,
      PRODUCT.salesOpen,
      PRODUCT.salesClose,
    ],
  );
  const productId = product.rows[0]?.id;
  if (productId === undefined) throw new Error("fall-2026 seed: the product upsert returned no id");

  const type = await db.query<{ id: string }>(
    `insert into option_types (product_id, name, position, menu_texts)
     values ($1, $2, $3, $4)
     on conflict (product_id, name) do update set position = excluded.position, menu_texts = excluded.menu_texts
     returning id`,
    [productId, OPTION_TYPE.name, OPTION_TYPE.position, OPTION_TYPE.menuTexts],
  );
  const typeId = type.rows[0]?.id;
  if (typeId === undefined) throw new Error("fall-2026 seed: the option type upsert returned no id");

  for (const option of OPTION_TYPE.options) {
    await db.query(
      `insert into options (option_type_id, name, price_cents, position)
       values ($1, $2, $3, $4)
       on conflict (option_type_id, name) do update
         set price_cents = excluded.price_cents, position = excluded.position`,
      [typeId, option.name, option.priceCents, option.position],
    );
  }
}
