# Production Runbook

How production was stood up in task 1.8 (issue 60) and taken live in task 1.9 (issue 61), how to
redo it, and the January cutover. Written 2026-11-15, the night it was stood up; the go-live steps
added 2026-11-30, the day they were done.

## What production is

- **App:** Vercel, Eric's personal account. Builds the `production` branch only. Public at
  `members.ohiocityfarm.com` since 2026-11-30; `haul-blond.vercel.app` still serves the same deploy.
  The link to it from the farm's Wix site is the farm's to make, not the developer's (Eric,
  2026-11-30).
- **Database:** Crunchy Bridge, the farm's team (Ohio City Farm), database `haul`. TLS is verified
  against the team's root, committed as `CRUNCHY_TEAM_CA` in `src/adapters/pg-connect.ts` (DEC-001).
- **Email:** Resend, Eric's personal account. `EMAIL_FROM` is `Ohio City Farm <lenny@ohiocityfarm.com>`:
  without the name in front, Gmail shows the sender as "lenny". Domain records live in Wix DNS.
  The From address must stay on `ohiocityfarm.com`, the one domain verified in Resend: on any other
  domain Resend refuses every send, sign-in codes included, so nobody can sign up or sign in.
  `EMAIL_REPLY_TO` is the inbox the farm reads, on any domain: every email carries it as Reply-To, so
  a member's reply goes there and not to the From address. Unset, a reply goes to the From address.
- **Payments:** Square **production**, the farm's own Square account, since 2026-11-30 (task 1.9).
  Real money moves.
- **No proxy.** `members.` points straight at Vercel (DEC-002); skipping Cloudflare's proxy was
  Eric's call on 2026-11-14 (session 6).
- **Final hosts:** decided after Phase 2. Azure, Cloudflare Workers and Amazon SES are all open
  (Eric, 2026-11-14, session 6; not elsewhere in the repo).

## Two database users, never mixed

- **`postgres`, the superuser.** Owns the schema and is the only user that ever migrates
  production. A later migration run as anyone else leaves its tables without haul_app's grants
  (DEC-037). Its password is rotated with Crunchy's dashboard button, not SQL.
- **`haul_app`, the app.** Logs in with its own password and holds only what the app-role
  migration grants. Only Vercel's `DATABASE_URL` uses it.

Both passwords live in the password manager and nowhere else.

**Keep passwords off the screen.** npm echoes every command after the shell has expanded it, so a
URL in a variable still prints in full. Read the URL into a variable without echo, and run npm with
`-s`, which stops npm printing the command:

```
read -rs OWNER_URL && export OWNER_URL      # paste the superuser URL ending in /haul, then Enter
```

## Standing it up from nothing

### 1. The app's login

As the superuser, from psql. Crunchy's query editor runs read-only and refuses this. Generate the
password (`openssl rand -base64 32 | tr -d '/+=' | head -c 32`) straight into the password manager,
then set it at psql's prompt, which neither echoes it nor writes it to history:

```
psql "$OWNER_URL"
```

```
create role haul_app login;
\password haul_app
```

Check it, typing the password at the prompt: `psql -W -h <host> -U haul_app -d haul -c "select current_user"`
prints `haul_app`. Grants come from the migration, not by hand.

### 2. Migrate

From a checkout of `production`, never `main` while Phase 1 is what production runs:

```
git fetch origin && git checkout --detach origin/production && npm ci
npm run -s db:migrate -- "$OWNER_URL"
```

Check the URL ends in `/haul`. On 2026-11-15 the first run went into the `postgres` database by
mistake; the cleanup is under "Gotchas".

### 3. The Supper Club's configuration, once

Same `production` checkout:

```
npm run -s db:seed:supper-club -- "$OWNER_URL" --production
```

It refuses when the Supper Club is already there, so it writes once; afterwards configuration is edited with
SQL (DEC-007). Run from `main`, it would write `main`'s dev first-pickup date: `main`'s
`db/seeds/supper-club.ts` is dev data.

The seed also writes the two reminders' day counts to `settings` (DEC-049), but it refuses after the
first run, so a production database that took the seed before `settings` existed has no rows. Insert
them by hand, as the owner, once the settings migration has run (issue 231). Until then the
reminders use their fallbacks, 14 and 3 days, so nothing breaks:

```
psql "$OWNER_URL" -c "insert into settings (key, value) values ('missing_menu_days', '14'), ('missing_note_days', '3') on conflict (key) do nothing"
```

Change one later with `update settings set value = '7' where key = 'missing_menu_days'`. A value that
is not a whole number is logged by the menu run and read as its fallback.

The employee discount's percent is a third row, `employee_discount_percent` (issue 316, DEC-069). Production needs no
insert, since the code's default, 10, applies when the row is absent. To change it, as the owner:

```
psql "$OWNER_URL" -c "insert into settings (key, value) values ('employee_discount_percent', '15') on conflict (key) do update set value = excluded.value"
```

The next weekly charge of every employee uses the new percent, and a week already on the ledger keeps its amount. A value
that is not a whole number, or is 100 or more, is logged and read as the default.

### 4. Vercel

- **Settings → Environments → Production → Branch Tracking:** `production`.
- **Settings → Build & Deployment → Ignored Build Step:** Custom,
  `[ "$VERCEL_GIT_COMMIT_REF" = "production" ] && exit 1 || exit 0`. Builds `production`, skips
  `main`, task branches and `sessions`. No preview deploys.
- **Environment variables:** every variable in `env.example` except the two `SQUARE_SANDBOX_*`,
  **Production scope only**, never "All Environments". `DATABASE_URL` logs in as `haul_app`.
  `SESSION_SECRET` is fresh (`openssl rand -base64 48`), never the dev one. Mark the secrets
  sensitive.
- **`NEXT_PUBLIC_*` are baked in at build time:** changing one needs a redeploy.
- **Deploying by hand:** Deployments → `…` → Create Deployment → `production`. The badge must say
  **Production**. If it says Preview, Branch Tracking is wrong: cancel, never promote a preview,
  since it was built without the Production variables.

### 5. Resend

The domain `ohiocityfarm.com` in Resend, with its records in Wix DNS: `resend._domainkey` (TXT),
`send` and `rsend` (CNAMEs), and `_dmarc` only if the domain has none already. They sit on their own
names and leave the farm's own mail (`secureserver.net`) alone. Each row must show Resend's
checkmark. API key: API Keys → Create, Sending access, domain `ohiocityfarm.com`, shown once.

### 6. Smoke test

Sign up through the app first: signing in with an address that has no account sends nothing, by
design. Then sign in with the emailed code, take a Supper Club subscription, and check the payment
in Square's dashboard and the subscription on the account page.

Since Square went to production (step 8) that means a real card and a real charge. The first one,
2026-11-30, was $42 as `mobius5kcrypto@gmail.com`; it shows in the farm's Square account, at the
farm's location, as "Custom Amount" (issue 297 names it). It was left standing by Eric's call. To
undo a test charge: refund it by hand in Square's dashboard, then delete that one member's
subscription rows as the owner, or it keeps holding a spot. Never step 8's block: it empties the
tables, every real member's subscription with them. Scoped to one address (lowercase), in one
transaction; not yet run on production, so look at the rows first:

```
psql "$OWNER_URL" -1 -v ON_ERROR_STOP=1 -c "delete from ledger where subscription_id in (select s.id from subscriptions s join members m on m.id = s.member_id where m.email = '<email>')" -c "delete from subscription_options where subscription_id in (select s.id from subscriptions s join members m on m.id = s.member_id where m.email = '<email>')" -c "delete from subscriptions where member_id = (select id from members where email = '<email>')"
```

### 7. DNS: `members.ohiocityfarm.com` — done 2026-11-30

Vercel → Settings → Domains → add `members.ohiocityfarm.com` to Production, then add the CNAME
Vercel shows to Wix DNS, host `members`. `SITE_URL` already names it, so sign-in links work as soon
as the domain is green. This is the step that made production public. Since issue 334, a Vercel
production build stops when `SITE_URL` is unset, empty or not https (`next.config.ts`), so the
previous deploy stays live; a variable lost after a good build makes every page answer 500.

### 8. Square production — done 2026-11-30, task 1.9 (issue 61)

The developer app must belong to the farm's Square account, or the money lands in someone else's
(spec open question 18).

1. **Clear what sandbox left**, as the owner. Count first, look at the rows, then delete in one
   block that refuses unless the counts match. On 2026-11-30 that was 2 subscriptions, 4
   subscription options, 2 ledger rows and 2 Square-customer links, all Eric's sandbox signups from
   task 1.8. Members stay; only their Square link goes:

```
psql "$OWNER_URL" -c "select (select count(*) from subscriptions) as subscriptions, (select count(*) from subscription_options) as subscription_options, (select count(*) from ledger) as ledger, (select count(*) from members where square_customer_id is not null) as square_linked_members"
```

```
psql "$OWNER_URL" -v ON_ERROR_STOP=1 -c 'do $$ declare n int; begin delete from ledger; get diagnostics n = row_count; if n <> 2 then raise exception $e$ledger: % rows, expected 2$e$, n; end if; delete from subscription_options; get diagnostics n = row_count; if n <> 4 then raise exception $e$subscription_options: % rows, expected 4$e$, n; end if; delete from subscriptions; get diagnostics n = row_count; if n <> 2 then raise exception $e$subscriptions: % rows, expected 2$e$, n; end if; update members set square_customer_id = null where square_customer_id is not null; get diagnostics n = row_count; if n <> 2 then raise exception $e$members: % rows, expected 2$e$, n; end if; raise notice $e$sandbox cleared$e$; end $$'
```

   The expected numbers are that night's; a rerun uses the counts it just took.

2. **Switch the five Square variables**, Production scope: `SQUARE_ENVIRONMENT=production`,
   `SQUARE_ACCESS_TOKEN`, `SQUARE_LOCATION_ID`, `NEXT_PUBLIC_SQUARE_APPLICATION_ID` and
   `NEXT_PUBLIC_SQUARE_LOCATION_ID`, all from the app's **Production** credentials. Set
   `FARM_CONTACT_EMAIL` at the same time: unset, the sold-out card leaves out its "Questions?" line.
   Redeploy by hand (step 4).

## Admins

The role is one column, `member` or `admin`, set by SQL as the owner; nothing in the app grants it.
On 2026-11-30 `eric@stoffer.net`, `lenny@resourcecleveland.org` and `gavin@resourcecleveland.org`
were made admins. The member signs in once first, so the row exists. Addresses are stored
lowercase, so type it lowercase:

```
psql "$OWNER_URL" -c "update members set role = 'admin' where email = '<email>'"
```

It should print `UPDATE 1`; `UPDATE 0` means no member has that address yet.

## Comping a member

A comped subscription is real and never charged (DEC-046). The member signs in once first, since the
command never creates one. From a `production` checkout:

```
npm run -s db:comp -- <email> "$OWNER_URL" --production
```

It refuses a member already holding an active Supper Club subscription. `COMPS_COUNT_TOWARD_CAP=true`
makes comps count toward the cap; unset, they do not.

## Ending a share after a refund in Square

A share can't be cancelled or refunded in the app (issue 361 holds the real cancel). When the farm refunds one in Square,
the app still shows it active and counts it against the cap, so end it by SQL. Find the share by the member's email, then
end it (`status` and `cancelled_at` are set together, and the ledger is not touched):

```
psql "$OWNER_URL" -c "select s.id, s.status from subscriptions s join members m on m.id = s.member_id join products p on p.id = s.product_id where m.email = '<email>' and p.billing = 'prepaid'"
psql "$OWNER_URL" -c "update subscriptions set status = 'cancelled', cancelled_at = now() where id = '<id>' and status = 'active'"
```

It should print `UPDATE 1`; `UPDATE 0` means the id is wrong or the share is already ended. The spot is free for the next buyer
once it is ended, and the member can buy again.

## Backups and restore

Crunchy Bridge backs the cluster up itself; how often was not recorded. A restore is a **fork**: a
new cluster made from a backup, beside production, which is left as it is. The fork holds what the
backup held, so anything written to production after it is missing. Haul's own independent dump is
not built yet (issue 353).

1. **Fork.** In Crunchy, open the production cluster, then Actions (top right) › Fork. The restore
   point defaults to the latest backup. Create. It was ready in about five minutes.
2. **Connect.** In the drill, `haul_app` logged in on the fork with production's password: its URL is
   the one in the password manager with the fork's host in place of production's. Build it there,
   never in a shell. Whether the `postgres` superuser's password carries over was not tried.
3. **Stop the charge run first.** Once `vercel.json` is on `production`, a charge run fires every
   hour against whatever `DATABASE_URL` points at, and a fork's ledger can be behind production's,
   so it could charge a week that was already paid. Disable the cron jobs in Vercel (Settings ›
   Cron Jobs) before the switch and turn them back on after.
4. **Point the app at it.** Note production's host, then set Vercel's `DATABASE_URL` (Production
   scope, sensitive) to the fork's `haul_app` URL and redeploy. From then on everything members do
   is written to the fork, and nothing reaches the old cluster.
5. **Then, in a drill:** set `DATABASE_URL` back to production's URL and redeploy. Whatever was
   written to the fork in between is lost, so keep the window short and check the fork's `members`
   for anyone who signed up. Then delete the fork.
6. **Or, in a real restore:** the fork is production from now on. Keep the old cluster until nothing
   more is needed from it, then delete that one. Never delete the fork.

### Restore drill, 2026-12-06

Run and witnessed by Eric. Forked production at its latest backup, ready in about five minutes.
Pointed production's `DATABASE_URL` at the fork's `haul_app` URL and redeployed: the app ran on it.
Created an account through the app; it was in the fork's `members` and not in production's. Pointed
`DATABASE_URL` back after about five minutes. Nobody else signed up in that window. Production had
no cron jobs yet (no `vercel.json` on `production`), so no charge run could fire.

## Crunchy's production-ready check

Crunchy's dashboard grades the cluster against its recommended settings. Gone through on 2026-12-08
by Eric, the day after go-live; what is left red is red on purpose.

- **Cluster protected:** on. It blocks deleting the cluster by mistake, and costs nothing.
- **Statement timeout, query minimum log timeout, pgbouncer, exhausted primary keys:** green as
  found.
- **Production instance, high availability, consistent maintenance window:** left off. Each needs a
  paid plan of at least $70 a month (Eric, 2026-12-08), for a club capped at 50 members whose load
  Hobby carries. Without high availability, a dead server is down until Crunchy recovers it or a
  fork replaces it (Backups and restore, above). Without a maintenance window, Crunchy picks when
  to restart, so a restart can land in the charge run after Monday's cutoff; a charge it can't
  confirm is recorded as an unknown outcome, not lost or doubled (`src/ledger-charge.ts`). Revisit
  when Haul takes on CSA shares or more members, or after an outage lands on a cutoff.
- **Log drain:** left off. It forwards Postgres's logs to a log service, and there is none; nobody
  would read them. Charge outcomes are recorded in the database, and the app's errors are in
  Vercel's runtime logs. If a log service is ever added, it is for Vercel's logs first.
- **Connecting with Postgres user:** yellow, and wrong about us. It saw only `postgres`
  connections, but the app's pool closes an idle connection after 10 seconds, so `haul_app` shows
  only while a page is being served. Checked on 2026-12-08 by watching while loading a page:

  ```
  psql "$OWNER_URL" -c "select usename, count(*) from pg_stat_activity where datname = 'haul' group by 1" -c '\watch 1'
  ```

  `haul_app` appeared beside `postgres`. If it ever doesn't, Vercel's `DATABASE_URL` has the
  superuser in it: swap in the `haul_app` URL and redeploy.

## The January cutover

When Phase 2 promotes `main` to `production` with `/promote-production`:

0. **Pin one commit of `main`** for the whole cutover, so a merge in between never ships a schema
   that wasn't migrated: migrate from it and promote it.
1. **Rehearse first.** `pg_dump` production (with its grants: never `--no-acl`). Create `haul_app`
   in the scratch cluster before restoring, or the restore's grants fail. Restore into a scratch
   database, run the pinned commit's migrations against it as the superuser, and smoke-test.
2. **Migrate production** as the superuser from a checkout of the pinned commit:
   `npm run -s db:migrate -- "$OWNER_URL"`. Until step 10 deploys, Phase 1's code runs against
   Phase 2's schema. That's expected: `main`'s migrations add, except `20261112020828_dated_picks.sql`,
   which updates `subscription_options`. Keep the window short.
3. **Mark the menu option type by hand.** `main`'s menus migration adds
   `option_types.menu_texts` false everywhere (`db/migrations/20261112224505_menus.sql:10`):
   `update option_types set menu_texts = true where name = 'Which menu';`
4. **Rename the two menu options** (issue 325), as the owner, after the migrate step. Standard becomes
   Omnivore (Non-Vegan, second) and Vegan becomes Herbivore (Vegan, first); the rows keep their ids, so
   subscriptions follow. It refuses while a charge is out, and unless it changes exactly
   two rows:
   ```
   psql "$OWNER_URL" -v ON_ERROR_STOP=1 -c 'do $$ declare n int; begin if exists (select 1 from ledger where status = $v$pending$v$ and charge_sent_at is not null) then raise exception $e$a charge is out: wait for it to settle$e$; end if; update options o set name = case o.name when $v$Vegan$v$ then $v$Herbivore$v$ else $v$Omnivore$v$ end, detail = case o.name when $v$Vegan$v$ then $v$Vegan$v$ else $v$Non-Vegan$v$ end, position = case o.name when $v$Vegan$v$ then 1 else 2 end from option_types t where t.id = o.option_type_id and t.name = $v$Which menu$v$ and o.name in ($v$Standard$v$, $v$Vegan$v$); get diagnostics n = row_count; if n <> 2 then raise exception $e$options: % rows renamed, expected 2$e$, n; end if; end $$'
   ```
   Rehearse it on the dump, then look at the join card after the cutover.
5. **Load the kinds of dish** (issue 321), as the owner, after the migrate step. The migration makes
   `dish_kinds` empty, and production's seed has run and refuses again, so the five kinds go in by hand,
   in the Write-Up's order. Without them the menu editor has no blocks. Re-runnable:
   ```
   psql "$OWNER_URL" -v ON_ERROR_STOP=1 -c "insert into dish_kinds (name, position) values ('Protein Main', 1), ('Grain or Bread', 2), ('Vegetable Side', 3), ('Salad', 4), ('Soup or Stew', 5) on conflict (name) do nothing"
   ```
   The same five are `SEED_DISH_KINDS` in `src/menus.ts`. The first meal by position (Herbivore after
   step 4) owns each menu's dish; the migration also drops `menu_texts`, and production has no menus to convert.
6. **Load the menu library** (issue 323), as the owner, after the kinds of dish (step 5) and the menu options'
   rename (step 4). Lenny's ten menus go in as dishes and swaps, on no week: the farm picks from them in the admin.
   It refuses unless `menus` is empty, so it writes once, and refuses naming the kind of dish or the
   meal it cannot find. Same `production` checkout, never `npx`, and no npm, so the URL is not echoed:
   ```
   ./node_modules/.bin/tsx db/seed.ts menu-library "$OWNER_URL" --production
   ```
7. **Raise the Supper Club's cap to 1000**, as the owner, after the migrate step (Eric, 2026-12-05).
   Production keeps the cap its first `supper-club` seed wrote. It refuses unless exactly one row changes:
   ```
   psql "$OWNER_URL" -v ON_ERROR_STOP=1 -c "do \$\$ declare n int; begin update products set cap = 1000 where name = 'Supper Club'; get diagnostics n = row_count; if n <> 1 then raise exception 'products: % rows, expected 1', n; end if; end \$\$"
   ```
8. **New variables** from `main`'s `env.example`: `CRON_SECRET`, `MENU_EMAIL_WEEKDAY` and
   `EMAIL_REPLY_TO`, before the deploy.
9. **The scheduler** is Vercel Cron, declared in `vercel.json` (issue 177), so it ships with the
   promote: the charge run hourly, the menu run at 13:00 and 14:00 UTC, the second a backup. The
   times stay in UTC all year, so the menu email goes at 8am in winter and 9am in summer. Vercel
   sends `CRON_SECRET` as the bearer, so step 8 must come first or every firing is a 404.
10. Promote, wait for the deploy, smoke-test. Press Reply on the sign-in email: the To line is the
    `EMAIL_REPLY_TO` address.
11. **Watch the scheduler.** The project's Settings › Cron Jobs lists both jobs. At the next hour,
    the charge run's log shows a 200. Its Run button fires one now, the way to see one sooner.

The same steps serve a move to another host: dump, restore, migrate, point the variables.

## Gotchas met

- **Crunchy's query editor** runs a read-only transaction. Use psql.
- **The wrong database.** If migrations land in `postgres` instead of `haul`, list what's there
  (`\dt public.*`, `\df public.*`, `\dT public.*`) and drop only our objects. That database is
  Crunchy's own. Connected to `postgres`:

```
begin;
drop owned by haul_app;
drop table _migrations, audit_log, ledger, members, option_types, options, products,
  rate_limit_hits, sign_in_codes, subscription_options, subscriptions cascade;
drop function if exists audit_event(text, text, jsonb), audit_event(text, text, jsonb, jsonb), audit_row();
drop domain nonblank_text;
commit;
```

  `drop owned` acts on the connected database only. **Before launch only, while `haul` holds
  nothing anyone needs**, `haul` can be started over from `postgres` with
  `drop database if exists haul with (force)` then `create database haul`. After launch that
  destroys production. The `haul_app` role survives either way, being cluster-wide.
- **A pasted password** goes into whatever transcript holds the paste. Rotate it at once.
- **`connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed`** means
  `OWNER_URL` is empty: `read -rs` shows nothing, so an Enter with no paste looks the same as one
  with. `echo ${#OWNER_URL}` prints its length without printing it.
- **`relation "subscriptions" does not exist`** means the URL ends in `/postgres`, not `/haul`.
  `select current_database()` says which.
- **"Something went wrong and nothing was charged"** on Join is `payError=error`: the signup failed
  before the charge. Vercel → Logs, search `signup step failed`; its `step` and `code` say which call
  failed. On 2026-11-30 it was `prepare` with Square's `UNAUTHORIZED`: `SQUARE_ACCESS_TOKEN` was not
  the Production token of the farm's app. Pasting the Production token again and redeploying fixed it.
- **"You already have a Supper Club subscription"** after a payment means a second submit,
  refused before any charge (`src/signup.ts`).
- **Open, unpaid orders in Square.** Square holds an open, unpaid order for each charge that was
  declined and never retried, and for each row that changed before it was paid. They are left there
  on purpose: they show in neither Square's transaction list nor its item sales report (issue 297's
  sandbox trial, 2026-11-30).
