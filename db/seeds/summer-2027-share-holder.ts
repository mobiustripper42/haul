/**
 * The `summer-2027-share-holder` seed (issue 285): one held share of the Summer 2027 season, so the sold-out card can be
 * reached by hand once the cap is set to 1 with one SQL line. It runs the `summer-2027` seed first, so it needs nothing else
 * loaded, and makes one member holding one active, not comped, subscription to the season's product, so `countHeldSpots`
 * counts it. It writes no cap of its own: the `summer-2027` seed writes that on every run.
 *
 * Each row is upserted on a key of its own (the member's email, the subscription's fixed id) and puts back only the columns it
 * names, so a second run changes nothing.
 */
import type { Client } from "../../src/adapters/pg-connect.js";
import { seed as summer2027, SUMMER_CSA_2027_PRODUCT_NAME } from "./summer-2027.js";

const HOLDER = { email: "share.holder@example.com", firstName: "Shari", lastName: "Holder", phone: "(216) 555-0144" };
const SUBSCRIPTION_ID = "5eed2000-0000-4000-8000-000000000001";
const PAID_AT = "2026-12-01T17:00:00Z";

export async function seed(db: Client): Promise<void> {
  await summer2027(db);

  const product = await db.query<{ id: string }>("select id from products where name = $1", [SUMMER_CSA_2027_PRODUCT_NAME]);
  const productId = product.rows[0]?.id;
  if (productId === undefined) throw new Error("summer-2027-share-holder seed: the season's product is missing");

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
    [HOLDER.email, HOLDER.firstName, HOLDER.lastName, HOLDER.phone, PAID_AT],
  );
  const memberId = member.rows[0]?.id;
  if (memberId === undefined) throw new Error("summer-2027-share-holder seed: the member upsert returned no id");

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
    [SUBSCRIPTION_ID, memberId, productId, "I agree to a one-time charge of $795 for the season.", PAID_AT, 79500],
  );
}
