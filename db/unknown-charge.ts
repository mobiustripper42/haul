/**
 * `npm run db:unknown-charge [email] [url]` (issue 296): sets one member's paid signup row back to `pending` with its charge
 * out (`charge_sent_at` set again: marking a row paid clears it), and raises its `amount_cents` by 100, so the charge run's next lookup finds Square's payment
 * for the wrong amount, can't confirm it and emails the admins. By-hand tooling for the recipe, not a seed: it needs a
 * subscription the app made. No test.
 *
 * With an email, that member's paid signup row (their subscription's first); without, the only one, else it exits non-zero
 * saying how many it found. Local only, at the URL `db/charge-run.ts` uses (`DEFAULT_DATABASE_URL` or the one optional URL
 * argument).
 */
import { fileURLToPath } from "node:url";
import { createClient } from "../src/adapters/pg-connect.js";
import { DEFAULT_DATABASE_URL } from "./migrate.js";
import { assertLocalUrl } from "./seed.js";

/** The optional member email and the optional database URL out of the arguments after the script's name: a URL carries `://`. */
export function parseArgs(args: string[]): { email: string | null; url: string } {
  let email: string | null = null;
  let url = DEFAULT_DATABASE_URL;
  for (const arg of args) {
    if (arg.includes("://")) url = arg;
    else email = arg;
  }
  return { email, url };
}

/** Puts the chosen paid signup row back to `pending` for $1 more than it was, and returns the member's email it chose. */
export async function unknownCharge({ email, url }: { email: string | null; url: string }): Promise<string> {
  assertLocalUrl(url);
  const db = createClient(url);
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string; email: string }>(
      `select l.id, m.email
         from ledger l
         join subscriptions s on s.id = l.subscription_id
         join members m on m.id = s.member_id
        where l.status = 'paid'
          and l.pickup_date = (select min(first.pickup_date) from ledger first where first.subscription_id = s.id)
          and ($1::text is null or lower(m.email) = lower($1))
        order by l.pickup_date, l.id`,
      [email],
    );
    const found = rows[0];
    if (!found || rows.length > 1) {
      const which = email === null ? "paid signup rows" : `paid signup rows for ${email}`;
      throw new Error(`Expected exactly one of ${which}, found ${rows.length}. ${email === null && rows.length > 1 ? "Pass the member's email." : ""}`.trim());
    }
    await db.query("update ledger set status = 'pending', charge_sent_at = now(), paid_at = null, square_payment_id = null, amount_cents = amount_cents + 100 where id = $1", [found.id]);
    return found.email;
  } finally {
    await db.end();
  }
}

// CLI: `tsx db/unknown-charge.ts [email] [url]`.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  unknownCharge(parseArgs(process.argv.slice(2)))
    .then((email) => console.log(`${email}'s paid signup row is now pending for $1 more than Square took.`))
    .catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
