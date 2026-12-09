/**
 * The `summer-2027-share-holder` seed (issue 285): one held share of the Summer 2027 season, so the sold-out card can be
 * reached by hand once the cap is set to 1 with one SQL line. It runs the `summer-2027` seed first, so it needs nothing else
 * loaded, and makes one member holding one active, not comped, subscription to the season's product, so `countHeldSpots`
 * counts it. It writes no cap of its own: the `summer-2027` seed writes that on every run.
 *
 * Each row is upserted on a key of its own (the member's email, the subscription's fixed id) and puts back only the columns it
 * names, so a second run changes nothing.
 *
 * Issue 292: the holder is one the app counts as a share holder, with a `paid` ledger row for the season's first week and a Full
 * share pick: `seedShareHolder` writes them, and the `season-now` seed calls it with a holder of its own.
 */
import type { Client } from "../../src/adapters/pg-connect.js";
import { firstWeek } from "../../src/pickup-week.js";
import { OPTION_TYPE, seed as summer2027, SUMMER_CSA_2027_PRODUCT_NAME } from "./summer-2027.js";

const HOLDER = { email: "share.holder@example.com", firstName: "Shari", lastName: "Holder", phone: "(216) 555-0144" };
const SUBSCRIPTION_ID = "5eed2000-0000-4000-8000-000000000001";
const PAID_AT = "2026-12-01T17:00:00Z";
/** The share the holder bought: the size of `OPTION_TYPE`'s first option, at its price. */
const SHARE = OPTION_TYPE.options[0];

export async function seed(db: Client): Promise<void> {
  await summer2027(db);

  const product = await db.query<{ id: string }>("select id from products where name = $1", [SUMMER_CSA_2027_PRODUCT_NAME]);
  const productId = product.rows[0]?.id;
  if (productId === undefined) throw new Error("summer-2027-share-holder seed: the season's product is missing");

  await seedShareHolder(db, productId, { ...HOLDER, subscriptionId: SUBSCRIPTION_ID, paidAt: PAID_AT });
}

/**
 * Issue 292: one share holder of the product: the member, the active subscription, the `paid` ledger row for the product's first
 * week and the Full share pick, each upserted on its own key. The `summer-2027-share-holder` and `season-now` seeds each call it
 * with their own holder. A run clears the holder's ledger rows and picks on any other week first, so a later run for a product
 * whose first week moved (`season-now`, a day later) leaves one of each; a run for the same week deletes nothing.
 */
export async function seedShareHolder(
  db: Client,
  productId: string,
  holder: { email: string; firstName: string; lastName: string; phone: string; subscriptionId: string; paidAt: string },
): Promise<void> {
  if (SHARE === undefined) throw new Error("seedShareHolder: the season has no first option");
  const row = (
    await db.query<{ first_pickup: string; first_offset: number | null }>(
      "select to_char(first_pickup_date, 'YYYY-MM-DD') as first_pickup, pickup_first_offset as first_offset from products where id = $1",
      [productId],
    )
  ).rows[0];
  if (row === undefined) throw new Error("seedShareHolder: the product is missing");
  // `firstWeek` reads only `firstPickupDate` and `pickupFirstOffset`; the other fields are there to fill the type.
  const week = firstWeek({
    id: productId,
    name: "",
    cap: 0,
    firstPickupDate: row.first_pickup,
    cutoffWeekday: 0,
    cutoffTime: "00:00",
    pickupFirstOffset: row.first_offset ?? 0,
    optionTypes: [],
  });

  const member = await db.query<{ id: string }>(
    `insert into members (email, language, role, first_name, last_name, phone, email_confirmed_at)
     values ($1, 'en', 'member', $2, $3, $4, $5)
     on conflict (email) do update
       set language = excluded.language,
           role = excluded.role,
           first_name = excluded.first_name,
           last_name = excluded.last_name,
           phone = excluded.phone,
           email_confirmed_at = coalesce(members.email_confirmed_at, excluded.email_confirmed_at)
     returning id`,
    [holder.email, holder.firstName, holder.lastName, holder.phone, holder.paidAt],
  );
  const memberId = member.rows[0]?.id;
  if (memberId === undefined) throw new Error("seedShareHolder: the member upsert returned no id");

  await db.query(
    `insert into subscriptions (id, member_id, product_id, status, comped, consent_text, consent_at, first_charge_cents, weekly_cents, created_at)
     values ($1, $2, $3, 'active', false, $4, $5, $6, $6, $5)
     on conflict (id) do update
       set member_id = excluded.member_id,
           product_id = excluded.product_id,
           status = excluded.status,
           comped = excluded.comped,
           consent_text = excluded.consent_text,
           consent_at = excluded.consent_at,
           first_charge_cents = excluded.first_charge_cents,
           weekly_cents = excluded.weekly_cents,
           created_at = excluded.created_at`,
    [holder.subscriptionId, memberId, productId, `I agree to a one-time charge of $${SHARE.priceCents / 100} for the season.`, holder.paidAt, SHARE.priceCents],
  );

  // The one paid week and the one pick are the product's first week's; any other week's row is an earlier run's.
  await db.query("delete from ledger where subscription_id = $1 and pickup_date <> $2::date", [holder.subscriptionId, week]);
  await db.query("delete from subscription_options where subscription_id = $1 and from_week <> $2::date", [holder.subscriptionId, week]);
  await db.query(
    `insert into ledger (subscription_id, pickup_date, amount_cents, status, attempt, square_payment_id, paid_at)
     values ($1, $2::date, $3, 'paid', 1, $4, $5)
     on conflict (subscription_id, pickup_date) do update
       set amount_cents = excluded.amount_cents,
           status = excluded.status,
           attempt = excluded.attempt,
           square_payment_id = excluded.square_payment_id,
           paid_at = excluded.paid_at`,
    [holder.subscriptionId, week, SHARE.priceCents, `SEED_SHARE_PAYMENT_${holder.subscriptionId}`, holder.paidAt],
  );
  await db.query(
    `insert into subscription_options (subscription_id, option_type_id, option_id, from_week)
     select $1, t.id, o.id, $4::date
       from option_types t
       join options o on o.option_type_id = t.id
      where t.product_id = $2 and t.name = $3 and o.name = $5
     on conflict (subscription_id, option_type_id, from_week) do update set option_id = excluded.option_id`,
    [holder.subscriptionId, productId, OPTION_TYPE.name, week, SHARE.name],
  );
}
