import type { AccountDetails } from "../create-account.js";
import { DEFAULT_LANGUAGE, type Language } from "../i18n.js";
import { DEFAULT_ROLE, DuplicateEmailError, normalizeEmail, type Member, type Role } from "../members.js";
import type { DishKind, Menu, MenuInput } from "../menus.js";
import type { Card } from "../ports/payments.js";
import {
  SignupRefusedError,
  type Actor,
  type AuditEvent,
  type AuditEventKind,
  type CardUpdateClaim,
  type DeclinedCharge,
  type EmailChange,
  type EnrolledWeek,
  type MemberSubscription,
  type MemberWeeks,
  type PendingCharge,
  type PendingSignup,
  type PendingSignupInput,
  type Repository,
  type SignupConfirmation,
  type Subscriber,
  type UnsubscribedMember,
  type WeekBoxes,
  type WeekCredit,
  type WeekDue,
  type WeekMade,
} from "../ports/repository.js";
import { pickupWeek, type ChangedWeek } from "../pickup-week.js";
import { sameChoices } from "../switch-meal.js";
import { isSoldOut, type Billing, type ProductOptionType, type ProductWithOptions } from "../products.js";
import { CODE_TTL_MS } from "../sign-in/code.js";
import type { SaveHold, SignInCode } from "../sign-in/store.js";
import { createPool, type Pool, type PoolClient } from "./pg-connect.js";

type MemberRow = {
  id: string;
  email: string;
  language: Language;
  role: Role;
  created_at: Date;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email_confirmed_at: Date | null;
  square_customer_id: string | null;
  menu_emails: boolean;
  employee: boolean;
};

const MEMBER_COLUMNS =
  "id, email, language, role, created_at, first_name, last_name, phone, email_confirmed_at, square_customer_id, menu_emails, employee";

const toMember = (row: MemberRow): Member => ({
  id: row.id,
  email: row.email,
  language: row.language,
  role: row.role,
  createdAt: row.created_at,
  firstName: row.first_name,
  lastName: row.last_name,
  phone: row.phone,
  emailConfirmedAt: row.email_confirmed_at,
  squareCustomerId: row.square_customer_id,
  menuEmails: row.menu_emails,
  employee: row.employee,
});

type EmailChangeRow = { member_id: string; new_email: string; code_hash: string; expires_at: Date; attempts: number };

type ProductRow = {
  id: string;
  name: string;
  cap: number;
  first_pickup_date: string;
  cutoff_weekday: number;
  cutoff_time: string;
  billing: Billing;
  last_pickup_date: string | null;
  sales_open: Date | null;
  sales_close: Date | null;
  pickup_first_offset: number;
  pickup_last_offset: number;
};

type OptionRow = {
  product_id: string;
  option_type_id: string;
  option_type_name: string;
  option_type_position: number;
  option_type_menu_texts: boolean;
  option_id: string | null;
  option_name: string | null;
  price_cents: number | null;
  option_position: number | null;
  option_detail: string | null;
};

type NamedPick = { typeName: string; optionName: string };

type PendingSignupRow = {
  subscription_id: string;
  ledger_id: string;
  ledger_status: PendingSignup["ledgerStatus"];
  attempt: number;
  square_card_id: string | null;
  charge_sent_at: Date | null;
  amount_cents: number;
  weekly_cents: number;
  pickup_date: string;
  created_at: Date;
  option_ids: string[];
  options: NamedPick[];
};

type SignInCodeRow = {
  member_id: string;
  code_hash: string;
  created_at: Date;
  expires_at: Date;
  attempts: number;
  consumed_at: Date | null;
  failed_since: Date | null;
  failed_in_window: number;
  link_hash: string | null;
  link_created_at: Date | null;
  link_expires_at: Date | null;
};

const toSignInCode = (row: SignInCodeRow): SignInCode => ({
  subjectId: row.member_id,
  codeHash: row.code_hash,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  attempts: row.attempts,
  consumedAt: row.consumed_at,
  failedSince: row.failed_since,
  failedInWindow: row.failed_in_window,
  linkHash: row.link_hash,
  linkCreatedAt: row.link_created_at,
  linkExpiresAt: row.link_expires_at,
});

// The shape Postgres accepts for a uuid parameter, any version.
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A well-formed id no row holds, bound in place of a string that is not a UUID, which Postgres would refuse to cast. */
const NO_SUCH_ID = "00000000-0000-0000-0000-000000000000";

/**
 * A menu's dishes over `menus m`, in kind position order, each with its kind's name and its swaps keyed by option id: the one
 * home of it, for every read of a menu (issue 321).
 */
const MENU_DISHES_SQL = `coalesce((
  select jsonb_agg(
           jsonb_build_object(
             'kindId', d.kind_id,
             'kind', k.name,
             'name', d.name,
             'swaps', coalesce((select jsonb_object_agg(s.option_id, s.name) from menu_swaps s where s.menu_id = d.menu_id and s.kind_id = d.kind_id), '{}'::jsonb)
           )
           order by k.position
         )
    from menu_dishes d
    join dish_kinds k on k.id = d.kind_id
   where d.menu_id = m.id
), '[]'::jsonb)`;

type MenuRow = { id: string; name: string; updated_at: Date; dishes: Menu["dishes"] };
const menuOf = (row: MenuRow): Menu => ({ id: row.id, name: row.name, dishes: row.dishes, updatedAt: row.updated_at });

/** A timestamptz column as its day in Cleveland, `YYYY-MM-DD`. Only ever given a column name written in this file. */
const clevelandDay = (column: string): string => `to_char(${column} at time zone 'America/New_York', 'YYYY-MM-DD')`;

/**
 * A `where` condition on `subscription_options so`: the row belongs to the set in effect for the week `weekExpr` gives
 * (DEC-033), the set with the latest `from_week` on or before it. The one home of the rule, used by `listMemberWeeks`,
 * `grantWeekCredits`, `switchPicks` and `findOptionsForWeek`. `weekExpr` is only ever an expression written in this file.
 */
const inEffectFor = (weekExpr: string): string =>
  `so.from_week = (select max(latest.from_week) from subscription_options latest
                    where latest.subscription_id = so.subscription_id and latest.from_week <= ${weekExpr})`;

/**
 * Issue 316: a condition on the members row aliased `alias`: the member is an employee, the mark set or the role admin. A
 * second copy of `isEmployee` (`src/members.ts`), since the query cannot call it; the repository contract holds the two together.
 */
const isEmployeeSql = (alias: string): string => `(${alias}.employee or ${alias}.role = 'admin')`;

/**
 * Issue 297: a scalar expression: the picks of the set in effect (`inEffectFor`) for the week `weekExpr` gives, of the
 * subscription `subscriptionExpr`, named, as a jsonb array of `{ typeName, optionName }` in option-type order; `[]` when no
 * set starts on or before the week. The one home of it, used by `findOptionsForWeeks` and the pending reads (`findPendingSignup`,
 * `selectPendingCharges`). Both arguments are only ever expressions written in this file.
 */
const namedPicksFor = (subscriptionExpr: string, weekExpr: string): string =>
  `coalesce((select jsonb_agg(jsonb_build_object('typeName', t.name, 'optionName', o.name) order by t.position, t.name)
               from subscription_options so
               join option_types t on t.id = so.option_type_id
               join options o on o.id = so.option_id
              where so.subscription_id = ${subscriptionExpr} and ${inEffectFor(weekExpr)}), '[]'::jsonb)`;

/**
 * Issue 150, AC6: a `select` of `option_type_id, option_id`, the picks of the paid ledger row `ledgerExpr` (a uuid
 * expression): those of the week credit spent on it when there is one, else the set in effect for the row's week
 * (DEC-033). The one home of the rule, used by `listMemberWeeks` and `grantWeekCredits`; used as
 * `join lateral (${rowPicks("l.id")}) picks on true`. `ledgerExpr` is only ever an expression written in this file.
 */
const rowPicks = (ledgerExpr: string): string =>
  `select spent_options.option_type_id, spent_options.option_id
     from week_credit_options spent_options join week_credits spent_credit on spent_credit.id = spent_options.week_credit_id
    where spent_credit.spent_on = ${ledgerExpr}
   union all
   select so.option_type_id, so.option_id
     from ledger picked_row join subscription_options so on so.subscription_id = picked_row.subscription_id
    where picked_row.id = ${ledgerExpr} and ${inEffectFor("picked_row.pickup_date")}
      and not exists (select 1 from week_credits spent_credit where spent_credit.spent_on = ${ledgerExpr})`;

/**
 * A condition: the week `weekExpr` of the product `productExpr` is closed (`pickup_weeks.closed_at` set). The one home of
 * the rule, used by `confirmSignupRows`, `enrolWeek`, `listPendingCharges` and `dropClosedWeekRow`. Both arguments are
 * only ever expressions written in this file.
 */
const weekClosed = (productExpr: string, weekExpr: string): string =>
  `exists (select 1 from pickup_weeks w where w.product_id = ${productExpr} and w.week_of = ${weekExpr} and w.closed_at is not null)`;

/**
 * A condition on `ledger l`: the row's charge is out (DEC-053): `charge_sent_at` is set, on a `pending` row (a signup's) or a
 * `declined` one (a card update's). The one home of the rule, used by `countHeldSpots`, `savePendingSignup`'s refusal, the
 * writes that name a charge, the card update's `out` and what `writeCard` leaves alone.
 */
const CHARGE_OUT = `l.status in ('pending', 'declined') and l.charge_sent_at is not null`;

/**
 * Issue 196: the `from` clause of the `declined` ledger rows of the subscription `s`: the one home of "this
 * subscription's declined rows", used by `HOLDS_DECLINED_ROW`, `holdsDeclinedRowBefore` and the account's declined week.
 */
const DECLINED_ROWS = `from ledger declined where declined.subscription_id = s.id and declined.status = 'declined'`;

/**
 * A condition on `subscriptions s`: the subscription holds a `declined` ledger row, in any week (issue 142). The one home
 * of the test, shared by `listSubscribers` and `listWeekBoxes`.
 */
const HOLDS_DECLINED_ROW = `exists (select 1 ${DECLINED_ROWS})`;

/**
 * Issue 196: a condition on `subscriptions s`: the subscription holds a `declined` row for a week before `weekExpr`, so
 * it is locked for that week. A declined row for the week itself, or a later one, does not lock it.
 */
const holdsDeclinedRowBefore = (weekExpr: string): string => `exists (select 1 ${DECLINED_ROWS} and declined.pickup_date < ${weekExpr})`;

/**
 * A condition on `subscriptions s`: the subscription is due the week `weekParam` (`$n`) as of the cutoff instant
 * `cutoffParam` (`$n`), issue 134 AC1, locked or not. It is `active`, or `cancelled` at or after the cutoff; the week is on
 * or after the first it paid for; and it has no `skipped` row for it. Whether it already holds a row for the week is
 * `enrolWeek`'s alone (its `on conflict`). `enrolWeek` selects by it, to write a locked week's row.
 */
const dueIgnoringDecline = (weekParam: string, cutoffParam: string): string =>
  `((s.status = 'active' or (s.status = 'cancelled' and s.cancelled_at >= ${cutoffParam}::timestamptz))
    and (select min(l.pickup_date) from ledger l where l.subscription_id = s.id and l.status = 'paid') <= ${weekParam}::date
    and not exists (select 1 from ledger l where l.subscription_id = s.id and l.pickup_date = ${weekParam}::date and l.status = 'skipped'))`;

/**
 * A condition on `subscriptions s`: `dueIgnoringDecline`, and (issue 196) the subscription is not locked: it holds no
 * `declined` row for an earlier week. The one home of "due", shared by `listWeekDue`, `listWeekBoxes` and `enrolWeek`.
 */
const dueAsOf = (weekParam: string, cutoffParam: string): string =>
  `(${dueIgnoringDecline(weekParam, cutoffParam)} and not ${holdsDeclinedRowBefore(`${weekParam}::date`)})`;

/** A `where` condition on `subscription_options so`: the row belongs to the subscription's newest set, whatever week it starts from. */
const NEWEST_SET = `so.from_week = (select max(newest.from_week) from subscription_options newest where newest.subscription_id = so.subscription_id)`;

/**
 * The hold both saves share, as a `where` clause appended to the statement (and its parameters): the
 * row holds an unused code, or an unused link, created less than `waitMs` before `now`. Empty
 * without a hold. `sign_in_codes.` is spelled out because an upsert's `where` also sees `excluded`.
 */
function holdWhere(hold: SaveHold | undefined, params: unknown[], keyword: "where" | "and" = "where"): string {
  if (!hold) return "";
  params.push(hold.now, hold.waitMs);
  const now = `$${params.length - 1}::timestamptz`;
  const wait = `$${params.length}::double precision * interval '1 millisecond'`;
  return `${keyword} not (
    (sign_in_codes.consumed_at is null and ${now} < sign_in_codes.created_at + ${wait})
    or (sign_in_codes.link_created_at is not null and ${now} < sign_in_codes.link_created_at + ${wait}))`;
}

/** What every query goes through: the pool, or inside `withActor` the transaction's one client. */
type Db = Pick<PoolClient, "query">;

/** `audit_log.actor` as text: `member:<uuid>` or `system:<name>`; empty for nobody, which reads back as null. */
const actorText = (actor: Actor): string => (actor === null ? "" : "member" in actor ? `member:${actor.member}` : `system:${actor.system}`);

export class PostgresRepository implements Repository {
  private readonly pool: Pool;
  private db: Db;
  // Set on the view `withActor` hands its function.
  private scoped = false;
  private readonly compsCountTowardCap: boolean;

  // TLS is applied inside the constructor, through `createPool`, per DEC-001.
  // Issue 194: `compsCountTowardCap` says whether comped subscriptions count as held spots; default false.
  constructor(url: string, options: { compsCountTowardCap?: boolean } = {}) {
    this.pool = createPool(url);
    this.db = this.pool;
    this.compsCountTowardCap = options.compsCountTowardCap ?? false;
  }

  async createMember(input: { email: string; language?: Language; role?: Role }): Promise<Member> {
    const email = normalizeEmail(input.email);
    // `on conflict do nothing`, not a caught 23505: a failed statement aborts a `withActor` transaction,
    // and a duplicate email is an ordinary outcome the caller may catch and go on from. A concurrent
    // insert of the same email waits on the unique index and then conflicts here too, so none is raised.
    const { rows } = await this.db.query<MemberRow>(
      `insert into members (email, language, role) values ($1, $2, $3)
       on conflict (email) do nothing
       returning ${MEMBER_COLUMNS}`,
      [email, input.language ?? DEFAULT_LANGUAGE, input.role ?? DEFAULT_ROLE],
    );
    if (!rows[0]) throw new DuplicateEmailError(email);
    return toMember(rows[0]);
  }

  async findMemberByEmail(email: string): Promise<Member | null> {
    const { rows } = await this.db.query<MemberRow>(`select ${MEMBER_COLUMNS} from members where email = $1`, [
      normalizeEmail(email),
    ]);
    return rows[0] ? toMember(rows[0]) : null;
  }

  async findMemberById(id: string): Promise<Member | null> {
    // Checked here, not by catching 22P02: a failed query aborts a `withActor` transaction.
    if (!UUID_SHAPE.test(id)) return null;
    const { rows } = await this.db.query<MemberRow>(`select ${MEMBER_COLUMNS} from members where id = $1`, [id]);
    return rows[0] ? toMember(rows[0]) : null;
  }

  /**
   * One upsert: a new email inserts, an unconfirmed member's details are replaced, and a confirmed
   * member's row is left alone (the `where` fails, so no row change is written) and read back. The
   * unique index serialises callers that arrive together, so two never make two rows.
   */
  async saveAccount(input: AccountDetails): Promise<Member> {
    const email = normalizeEmail(input.email);
    const { rows } = await this.db.query<MemberRow>(
      `insert into members (email, first_name, last_name, phone, language) values ($1, $2, $3, $4, $5)
       on conflict (email) do update
         set first_name = excluded.first_name,
             last_name = excluded.last_name,
             phone = excluded.phone,
             language = excluded.language
         where members.email_confirmed_at is null
       returning ${MEMBER_COLUMNS}`,
      [email, input.firstName, input.lastName, input.phone, input.language],
    );
    if (rows[0]) return toMember(rows[0]);
    const confirmed = await this.findMemberByEmail(email);
    if (!confirmed) throw new Error("saveAccount: the member vanished between the upsert and the read");
    return confirmed;
  }

  async confirmMemberEmail(memberId: string, now: Date): Promise<void> {
    if (!UUID_SHAPE.test(memberId)) return;
    await this.db.query("update members set email_confirmed_at = $2 where id = $1 and email_confirmed_at is null", [
      memberId,
      now,
    ]);
  }

  async saveMemberDetails(memberId: string, details: { firstName: string; lastName: string; phone: string; language: Language; menuEmails: boolean }): Promise<Member> {
    const { rows } = await this.db.query<MemberRow>(
      `update members set first_name = $2, last_name = $3, phone = $4, language = $5, menu_emails = $6 where id = $1 returning ${MEMBER_COLUMNS}`,
      [memberId, details.firstName, details.lastName, details.phone, details.language, details.menuEmails],
    );
    if (!rows[0]) throw new Error(`saveMemberDetails: no member ${memberId}`);
    return toMember(rows[0]);
  }

  async startEmailChange(input: { memberId: string; newEmail: string; codeHash: string; now: Date }): Promise<void> {
    await this.db.query(
      `insert into email_changes (member_id, new_email, code_hash, created_at, expires_at, attempts)
       values ($1, $2, $3, $4, $5, 0)
       on conflict (member_id) do update
         set new_email = excluded.new_email,
             code_hash = excluded.code_hash,
             created_at = excluded.created_at,
             expires_at = excluded.expires_at,
             attempts = 0`,
      [input.memberId, normalizeEmail(input.newEmail), input.codeHash, input.now, new Date(input.now.getTime() + CODE_TTL_MS)],
    );
  }

  async findEmailChange(memberId: string): Promise<EmailChange | null> {
    if (!UUID_SHAPE.test(memberId)) return null;
    const { rows } = await this.db.query<EmailChangeRow>(
      "select member_id, new_email, code_hash, expires_at, attempts from email_changes where member_id = $1",
      [memberId],
    );
    return rows[0]
      ? { memberId: rows[0].member_id, newEmail: rows[0].new_email, codeHash: rows[0].code_hash, expiresAt: rows[0].expires_at, attempts: rows[0].attempts }
      : null;
  }

  async countEmailChangeAttempt(memberId: string): Promise<number> {
    if (!UUID_SHAPE.test(memberId)) return 0;
    const { rows } = await this.db.query<{ attempts: number }>(
      "update email_changes set attempts = attempts + 1 where member_id = $1 returning attempts",
      [memberId],
    );
    return rows[0]?.attempts ?? 0;
  }

  /**
   * One statement: the pending row is deleted and its address becomes the member's email, confirmed at `now`. An
   * address another member holds changes nothing and leaves the row, raised as `DuplicateEmailError`. Guarded in the
   * statement rather than caught as a 23505, like `createMember`: a failed statement aborts a `withActor` transaction.
   */
  async applyEmailChange(memberId: string, now: Date): Promise<Member> {
    const { rows } = await this.db.query<MemberRow>(
      `with change as (select new_email from email_changes where member_id = $1),
            applied as (
              update members set email = change.new_email, email_confirmed_at = $2
                from change
               where members.id = $1
                 and not exists (select 1 from members other where other.email = change.new_email and other.id <> $1)
              returning ${MEMBER_COLUMNS.split(", ").map((column) => `members.${column}`).join(", ")}
            ),
            dropped as (delete from email_changes where member_id = $1 and exists (select 1 from applied))
       select * from applied`,
      [memberId, now],
    );
    if (rows[0]) return toMember(rows[0]);
    const pending = await this.findEmailChange(memberId);
    if (!pending) throw new Error(`applyEmailChange: no pending change for member ${memberId}`);
    throw new DuplicateEmailError(pending.newEmail);
  }

  async dropEmailChange(memberId: string): Promise<void> {
    if (!UUID_SHAPE.test(memberId)) return;
    await this.db.query("delete from email_changes where member_id = $1", [memberId]);
  }

  async listProducts(): Promise<ProductWithOptions[]> {
    return this.readProducts("true", []);
  }

  async findProductByName(name: string): Promise<ProductWithOptions | null> {
    return (await this.readProducts("name = $1", [name]))[0] ?? null;
  }

  /** The one read of products and their option types, by name, behind `findProductByName` and `listProducts` (issue 282). */
  private async readProducts(where: string, parameters: string[]): Promise<ProductWithOptions[]> {
    const products = await this.db.query<ProductRow>(
      `select id, name, cap, to_char(first_pickup_date, 'YYYY-MM-DD') as first_pickup_date,
              cutoff_weekday, cutoff_time::text as cutoff_time, billing,
              to_char(last_pickup_date, 'YYYY-MM-DD') as last_pickup_date, sales_open, sales_close,
              pickup_first_offset, pickup_last_offset
         from products where ${where} order by name`,
      parameters,
    );
    if (products.rows.length === 0) return [];

    const { rows } = await this.db.query<OptionRow>(
      `select t.product_id, t.id as option_type_id, t.name as option_type_name, t.position as option_type_position,
              t.menu_texts as option_type_menu_texts,
              o.id as option_id, o.name as option_name, o.price_cents, o.position as option_position,
              o.detail as option_detail
         from option_types t
         left join options o on o.option_type_id = t.id
        where t.product_id = any($1::uuid[])
        order by t.position, t.name, o.position, o.name`,
      [products.rows.map((row) => row.id)],
    );
    return products.rows.map((row) => {
      const optionTypes: ProductOptionType[] = [];
      for (const r of rows.filter((r) => r.product_id === row.id)) {
        let type = optionTypes.at(-1);
        if (type?.id !== r.option_type_id) {
          type = {
            id: r.option_type_id,
            name: r.option_type_name,
            position: r.option_type_position,
            menuTexts: r.option_type_menu_texts,
            options: [],
          };
          optionTypes.push(type);
        }
        if (r.option_id !== null) {
          type.options.push({
            id: r.option_id,
            name: r.option_name as string,
            priceCents: r.price_cents as number,
            position: r.option_position as number,
            detail: r.option_detail,
          });
        }
      }
      return {
        id: row.id,
        name: row.name,
        cap: row.cap,
        firstPickupDate: row.first_pickup_date,
        cutoffWeekday: row.cutoff_weekday,
        cutoffTime: row.cutoff_time,
        billing: row.billing,
        lastPickupDate: row.last_pickup_date,
        salesOpen: row.sales_open,
        salesClose: row.sales_close,
        pickupFirstOffset: row.pickup_first_offset,
        pickupLastOffset: row.pickup_last_offset,
        optionTypes,
      };
    });
  }

  async setMemberSquareCustomer(memberId: string, customerId: string): Promise<void> {
    if (!UUID_SHAPE.test(memberId)) return;
    await this.db.query("update members set square_customer_id = $2 where id = $1", [memberId, customerId]);
  }

  async findActiveSubscription(memberId: string, productId: string): Promise<{ id: string } | null> {
    if (!UUID_SHAPE.test(memberId) || !UUID_SHAPE.test(productId)) return null;
    const { rows } = await this.db.query<{ id: string }>(
      "select id from subscriptions where member_id = $1 and product_id = $2 and status = 'active' order by created_at limit 1",
      [memberId, productId],
    );
    return rows[0] ? { id: rows[0].id } : null;
  }

  async findPendingSignup(memberId: string, productId: string): Promise<PendingSignup | null> {
    if (!UUID_SHAPE.test(memberId) || !UUID_SHAPE.test(productId)) return null;
    const { rows } = await this.db.query<PendingSignupRow>(
      `select s.id as subscription_id, l.id as ledger_id, l.status as ledger_status, l.attempt, s.square_card_id, l.charge_sent_at,
              l.amount_cents, s.weekly_cents, to_char(l.pickup_date, 'YYYY-MM-DD') as pickup_date, s.created_at,
              array(select so.option_id::text from subscription_options so where so.subscription_id = s.id) as option_ids,
              ${namedPicksFor("s.id", "l.pickup_date")} as options
         from subscriptions s
         join ledger l on l.subscription_id = s.id
        where s.member_id = $1 and s.product_id = $2 and s.status = 'pending'
        order by l.pickup_date
        limit 1`,
      [memberId, productId],
    );
    const row = rows[0];
    return row
      ? {
          subscriptionId: row.subscription_id,
          ledgerId: row.ledger_id,
          ledgerStatus: row.ledger_status,
          attempt: row.attempt,
          squareCardId: row.square_card_id,
          chargeSentAt: row.charge_sent_at,
          amountCents: row.amount_cents,
          weeklyCents: row.weekly_cents,
          pickupDate: row.pickup_date,
          createdAt: row.created_at,
          optionIds: row.option_ids,
          options: row.options,
        }
      : null;
  }

  /**
   * The pending subscription, its picks and its ledger row, in one transaction under a lock on the member
   * row, which a bind and a confirm take too, so neither lands between the checks and the write. With the
   * lock held it refuses (`SignupRefusedError`) when the member holds an active subscription to the product,
   * or when the pending row's charge is out (its ledger row pending with `charge_sent_at` set): that row is frozen.
   * Otherwise the upsert on the one-pending-row index makes a double submit one signup. A decline charged nothing, so the
   * row after one goes back to pending as the next attempt; a pending row keeps its attempt.
   */
  async savePendingSignup(input: PendingSignupInput): Promise<PendingSignup> {
    if (!this.scoped) return this.withActor(null, (repo) => repo.savePendingSignup(input));
    await this.db.query("select id from members where id = $1 for update", [input.memberId]);
    const { rows: refusals } = await this.db.query<{ refused: boolean }>(
      `select exists (select 1 from subscriptions where member_id = $1 and product_id = $2 and status = 'active')
           or exists (select 1 from subscriptions s join ledger l on l.subscription_id = s.id
                       where s.member_id = $1 and s.product_id = $2 and s.status = 'pending'
                         and l.status = 'pending' and ${CHARGE_OUT}) as refused`,
      [input.memberId, input.productId],
    );
    if (refusals[0]?.refused) throw new SignupRefusedError();
    const { rows } = await this.db.query<{ id: string }>(
      `insert into subscriptions (member_id, product_id, status, consent_text, consent_at, first_charge_cents, weekly_cents)
       values ($1, $2, 'pending', $3, $4, $5, $6)
       on conflict (member_id, product_id) where status = 'pending' do update
         set consent_text = excluded.consent_text,
             consent_at = excluded.consent_at,
             first_charge_cents = excluded.first_charge_cents,
             weekly_cents = excluded.weekly_cents
       returning id`,
      [input.memberId, input.productId, input.consentText, input.consentAt, input.firstChargeCents, input.weeklyCents],
    );
    const subscriptionId = (rows[0] as { id: string }).id;

    // The one set, at the ledger row's week. A pending subscription has no history, so a retry replaces it.
    const typeIds = Object.keys(input.choices);
    const optionIds = typeIds.map((typeId) => input.choices[typeId]);
    await this.db.query("delete from subscription_options where subscription_id = $1", [subscriptionId]);
    await this.db.query(
      `insert into subscription_options (subscription_id, option_type_id, option_id, from_week)
       select $1, picked.option_type_id, picked.option_id, $4::date from unnest($2::uuid[], $3::uuid[]) as picked (option_type_id, option_id)`,
      [subscriptionId, typeIds, optionIds, input.pickupDate],
    );

    const ledger = await this.db.query<{ id: string; status: string }>(
      "select id, status from ledger where subscription_id = $1 order by pickup_date limit 1 for update",
      [subscriptionId],
    );
    const earlier = ledger.rows[0];
    if (!earlier) {
      await this.db.query(
        "insert into ledger (subscription_id, pickup_date, amount_cents, status) values ($1, $2, $3, 'pending')",
        [subscriptionId, input.pickupDate, input.firstChargeCents],
      );
    } else {
      const declined = earlier.status === "declined";
      await this.db.query(
        `update ledger
            set pickup_date = $2,
                amount_cents = $3,
                status = case when $4::boolean then 'pending' else status end,
                attempt = case when $4::boolean then attempt + 1 else attempt end
          where id = $1`,
        [earlier.id, input.pickupDate, input.firstChargeCents, declined],
      );
    }
    const saved = await this.findPendingSignup(input.memberId, input.productId);
    return saved as PendingSignup;
  }

  /**
   * Marks the charge sent on the ledger row where the subscription is pending and the row is pending with none out, and
   * returns the amount and attempt the same statement read from the row: that is what the caller charges. No row, no
   * start. The member row is locked first, then the product row, so two starts for the last spot take turns; a
   * confirm takes only the member lock, so the order cannot deadlock. The row's own state outranks the cap: a
   * row that cannot start returns null before the count is read, and a full product returns "sold_out".
   */
  async startSignupCharge(subscriptionId: string, now: Date): Promise<{ amountCents: number; attempt: number } | "sold_out" | null> {
    if (!UUID_SHAPE.test(subscriptionId)) return null;
    if (!this.scoped) return this.withActor(null, (repo) => repo.startSignupCharge(subscriptionId, now));
    await this.db.query(
      "select m.id from members m join subscriptions s on s.member_id = m.id where s.id = $1 for update of m",
      [subscriptionId],
    );
    const { rows: products } = await this.db.query<{ id: string; cap: number }>(
      "select p.id, p.cap from products p join subscriptions s on s.product_id = p.id where s.id = $1 for update of p",
      [subscriptionId],
    );
    const product = products[0];
    if (!product) return null;
    const { rows: startable } = await this.db.query<{ id: string }>(
      `select s.id from subscriptions s join ledger l on l.subscription_id = s.id
        where s.id = $1 and s.status = 'pending' and l.status = 'pending' and l.charge_sent_at is null`,
      [subscriptionId],
    );
    if (!startable[0]) return null;
    if (isSoldOut(product, await this.countHeldSpots(product.id))) return "sold_out";
    const { rows } = await this.db.query<{ amount_cents: number; attempt: number }>(
      `update ledger l set charge_sent_at = $2
         from subscriptions s
        where s.id = $1 and l.subscription_id = s.id and s.status = 'pending' and l.status = 'pending' and l.charge_sent_at is null
        returning l.amount_cents, l.attempt`,
      [subscriptionId, now],
    );
    return rows[0] ? { amountCents: rows[0].amount_cents, attempt: rows[0].attempt } : null;
  }

  /**
   * Clears `charge_sent_at` of a row whose charge is out and is still the one sent at `sentAt`, in one statement, and says
   * what the row is: a signup's `pending` row stays `pending` on the next attempt (the next card is a new request under a
   * new key); a card update's `declined` one stays `declined` at its attempt, which its claim already bumped. Null, writing
   * nothing, when the row has no charge out or another charge's stamp.
   */
  async abandonCharge(ledgerId: string, sentAt: Date): Promise<"pending" | "declined" | null> {
    if (!UUID_SHAPE.test(ledgerId)) return null;
    const { rows } = await this.db.query<{ status: "pending" | "declined" }>(
      `update ledger l
          set charge_sent_at = null,
              attempt = case when l.status = 'pending' then l.attempt + 1 else l.attempt end
        where l.id = $1 and l.charge_sent_at = $2::timestamptz and ${CHARGE_OUT}
        returning l.status`,
      [ledgerId, sentAt],
    );
    return rows[0]?.status ?? null;
  }

  /**
   * The three writes that name the charge they mean, each one statement whose condition is the charge's attempt and stamp,
   * so of two that read the same stamp one writes and the other finds it gone. A stamp written is the later of `now` and
   * the one replaced + 1 ms.
   */
  private static readonly NEXT_STAMP = "greatest($4::timestamptz, $3::timestamptz + interval '1 millisecond')";

  async markChargeSent(ledgerId: string, attempt: number, expected: Date, now: Date): Promise<Date | null> {
    if (!UUID_SHAPE.test(ledgerId)) return null;
    const { rows } = await this.db.query<{ charge_sent_at: Date }>(
      `update ledger l set charge_sent_at = ${PostgresRepository.NEXT_STAMP}
        where l.id = $1 and l.attempt = $2 and l.charge_sent_at = $3::timestamptz and ${CHARGE_OUT}
        returning l.charge_sent_at`,
      [ledgerId, attempt, expected, now],
    );
    return rows[0]?.charge_sent_at ?? null;
  }

  async restartCharge(ledgerId: string, attempt: number, expected: Date, now: Date): Promise<{ attempt: number; sentAt: Date } | null> {
    if (!UUID_SHAPE.test(ledgerId)) return null;
    const { rows } = await this.db.query<{ attempt: number; charge_sent_at: Date }>(
      `update ledger l set attempt = l.attempt + 1, charge_sent_at = ${PostgresRepository.NEXT_STAMP}
        where l.id = $1 and l.attempt = $2 and l.charge_sent_at = $3::timestamptz and ${CHARGE_OUT}
        returning l.attempt, l.charge_sent_at`,
      [ledgerId, attempt, expected, now],
    );
    return rows[0] ? { attempt: rows[0].attempt, sentAt: rows[0].charge_sent_at } : null;
  }

  async restoreChargeSent(ledgerId: string, attempt: number, expected: Date, previous: Date): Promise<boolean> {
    if (!UUID_SHAPE.test(ledgerId)) return false;
    const { rowCount } = await this.db.query(
      `update ledger l set charge_sent_at = $4::timestamptz
        where l.id = $1 and l.attempt = $2 and l.charge_sent_at = $3::timestamptz and ${CHARGE_OUT}`,
      [ledgerId, attempt, expected, previous],
    );
    return rowCount === 1;
  }

  /**
   * The card update with nothing owed, under the member row's lock: the claim's refusals (`cardUpdateRefusal`), then the
   * card on file replaced and the closed weeks' declined rows deleted (`writeCard`).
   */
  async replaceSubscriptionCard(subscriptionId: string, card: Card): Promise<"replaced" | "busy" | "inactive"> {
    if (!UUID_SHAPE.test(subscriptionId)) return "inactive";
    if (!this.scoped) return this.withActor(null, (repo) => repo.replaceSubscriptionCard(subscriptionId, card));
    const refusal = await this.cardUpdateRefusal(subscriptionId);
    if (refusal !== null) return refusal === "out" ? "busy" : refusal;
    await this.writeCard(subscriptionId, card);
    return "replaced";
  }

  /**
   * The decision both card-update writes share, after locking the member row: `inactive` when the subscription is not
   * `active`, then `out` when any row's charge is out (a `pending` or a `declined` one with `charge_sent_at` set), then `busy`
   * when it has a card on file and holds a `pending` row, whatever its week; else null. A `pending` row with no charge out
   * on a subscription with no card does not make it busy: the card saved is the one that row's charge uses.
   */
  private async cardUpdateRefusal(subscriptionId: string): Promise<"inactive" | "out" | "busy" | null> {
    await this.db.query(
      "select m.id from members m join subscriptions s on s.member_id = m.id where s.id = $1 for update of m",
      [subscriptionId],
    );
    const { rows: active } = await this.db.query<{ id: string }>("select id from subscriptions where id = $1 and status = 'active'", [subscriptionId]);
    if (!active[0]) return "inactive";
    const { rows: out } = await this.db.query<{ id: string }>(`select l.id from ledger l where l.subscription_id = $1 and ${CHARGE_OUT} limit 1`, [subscriptionId]);
    if (out[0]) return "out";
    const { rows: waiting } = await this.db.query<{ id: string }>(
      `select l.id from ledger l join subscriptions s on s.id = l.subscription_id
        where l.subscription_id = $1 and l.status = 'pending' and s.square_card_id is not null limit 1`,
      [subscriptionId],
    );
    return waiting[0] ? "busy" : null;
  }

  /**
   * Puts the card's id, brand and last four on the subscription and deletes its closed weeks' `declined` rows (DEC-041),
   * except one whose charge is out: the one write of a new card on file.
   */
  private async writeCard(subscriptionId: string, card: Card): Promise<void> {
    await this.db.query("update subscriptions set square_card_id = $2, card_brand = $3, card_last4 = $4 where id = $1", [
      subscriptionId,
      card.id,
      card.brand,
      card.last4,
    ]);
    await this.db.query(
      `delete from ledger l using subscriptions s
        where l.subscription_id = $1 and s.id = l.subscription_id and l.status = 'declined' and l.charge_sent_at is null
          and ${weekClosed("s.product_id", "l.pickup_date")}`,
      [subscriptionId],
    );
  }

  async countHeldSpots(productId: string): Promise<number> {
    if (!UUID_SHAPE.test(productId)) return 0;
    const { rows } = await this.db.query<{ held: number }>(
      `select count(*)::int as held
         from subscriptions s
        where s.product_id = $1
          and ($2 or not s.comped)
          and (s.status = 'active'
               or (s.status = 'pending'
                   and exists (select 1 from ledger l where l.subscription_id = s.id and l.status = 'pending' and ${CHARGE_OUT})))`,
      [productId, this.compsCountTowardCap],
    );
    return rows[0]?.held ?? 0;
  }

  /**
   * Ends a row that is `pending`, or `declined` with its charge out (a card update's), as `declined` with no charge out. True
   * only when this call did; a card update's row keeps the attempt its claim bumped. With `attempt`, only a row at that attempt.
   */
  async recordSignupDecline(ledgerId: string, attempt?: number): Promise<boolean> {
    if (!UUID_SHAPE.test(ledgerId)) return false;
    const { rowCount } = await this.db.query(
      `update ledger l set status = 'declined', charge_sent_at = null
        where l.id = $1 and (l.status = 'pending' or ${CHARGE_OUT}) and ($2::int is null or l.attempt = $2::int)`,
      [ledgerId, attempt ?? null],
    );
    return rowCount === 1;
  }

  /**
   * Flips the ledger row and its subscription together, under the member row's lock, clearing the charge out: a concurrent
   * confirm waits, re-reads the row and finds it paid, so it says "already", whatever amount it brings. An amount that is not
   * the ledger's leaves both rows as they are and says "mismatch". With `card`, the same transaction writes it
   * (`writeCard`); with none, a `declined` row whose charge was out (a card update's, whose card could not be saved) takes the
   * old card off file, so nothing charges it again. "already" and "mismatch" write no card. The product row is locked after the member row,
   * as closing a week locks it, so a confirmation that lands after its week closed sees the closure and grants
   * its week credit itself.
   */
  async confirmSignupRows(
    ledgerId: string,
    paymentId: string,
    amountCents: number,
    now: Date,
    card?: Card,
  ): Promise<"confirmed" | "already" | "mismatch"> {
    if (!UUID_SHAPE.test(ledgerId)) return "already";
    if (!this.scoped) return this.withActor(null, (repo) => repo.confirmSignupRows(ledgerId, paymentId, amountCents, now, card));
    await this.db.query(
      `select m.id from members m
         join subscriptions s on s.member_id = m.id
         join ledger l on l.subscription_id = s.id
        where l.id = $1 for update of m`,
      [ledgerId],
    );
    await this.db.query(
      `select p.id from products p
         join subscriptions s on s.product_id = p.id
         join ledger l on l.subscription_id = s.id
        where l.id = $1 for update of p`,
      [ledgerId],
    );
    const { rows: held } = await this.db.query<{ status: string; amount_cents: number; subscription_id: string; charge_sent_at: Date | null }>(
      "select status, amount_cents, subscription_id, charge_sent_at from ledger where id = $1 for update",
      [ledgerId],
    );
    const row = held[0];
    if (!row || row.status === "paid") return "already";
    if (row.amount_cents !== amountCents) return "mismatch";
    await this.db.query("update ledger set status = 'paid', square_payment_id = $2, paid_at = $3, charge_sent_at = null where id = $1", [
      ledgerId,
      paymentId,
      now,
    ]);
    if (card) await this.writeCard(row.subscription_id, card);
    else if (row.status === "declined" && row.charge_sent_at !== null) {
      await this.db.query("update subscriptions set square_card_id = null, card_brand = null, card_last4 = null where id = $1", [row.subscription_id]);
    }
    // Only a signup's subscription turns active: a charge run's row on an active or a cancelled one leaves its status.
    await this.db.query("update subscriptions set status = 'active' where id = $1 and status = 'pending'", [row.subscription_id]);
    const { rows: weeks } = await this.db.query<{ product_id: string; pickup_date: string; closed: boolean }>(
      `select s.product_id, to_char(l.pickup_date, 'YYYY-MM-DD') as pickup_date,
              ${weekClosed("s.product_id", "l.pickup_date")} as closed
         from ledger l join subscriptions s on s.id = l.subscription_id
        where l.id = $1`,
      [ledgerId],
    );
    const week = weeks[0];
    if (week?.closed) await this.grantWeekCredits(week.product_id, week.pickup_date, now, ledgerId);
    return "confirmed";
  }

  async findSignupConfirmation(memberId: string, productId: string): Promise<SignupConfirmation | null> {
    return (await this.findSubscriptionOf(memberId, productId, ["active"]))?.confirmation ?? null;
  }

  async findMemberSubscription(memberId: string, productId: string): Promise<MemberSubscription | null> {
    const found = await this.findSubscriptionOf(memberId, productId, ["active", "cancelled"]);
    return found && { ...found.confirmation, status: found.status, cancelledAt: found.cancelledAt, declinedWeek: found.declinedWeek, needsCard: found.needsCard };
  }

  /** The member's newest subscription to the product with one of `statuses` and a paid row: its signup details, status and cancel time. */
  private async findSubscriptionOf(
    memberId: string,
    productId: string,
    statuses: ("active" | "cancelled")[],
  ): Promise<{ confirmation: SignupConfirmation; status: "active" | "cancelled"; cancelledAt: Date | null; declinedWeek: string | null; needsCard: boolean } | null> {
    if (!UUID_SHAPE.test(memberId) || !UUID_SHAPE.test(productId)) return null;
    const found = await this.db.query<{
      id: string;
      status: "active" | "cancelled";
      cancelled_at: Date | null;
      pickup_date: string;
      charged_date: string;
      first_charge_cents: number;
      weekly_cents: number;
      first_day: string | null;
      last_day: string | null;
      pickup_first_offset: number;
      pickup_last_offset: number;
      declined_week: string | null;
      needs_card: boolean;
    }>(
      `select s.id, s.status, s.cancelled_at, (s.status = 'active' and not s.comped and s.square_card_id is null) as needs_card, to_char(l.pickup_date, 'YYYY-MM-DD') as pickup_date, ${clevelandDay("l.paid_at")} as charged_date,
              s.first_charge_cents, s.weekly_cents,
              (select to_char(min(declined.pickup_date), 'YYYY-MM-DD') ${DECLINED_ROWS}) as declined_week,
              to_char(w.first_day, 'YYYY-MM-DD') as first_day, to_char(w.last_day, 'YYYY-MM-DD') as last_day,
              p.pickup_first_offset, p.pickup_last_offset
         from subscriptions s
         join products p on p.id = s.product_id
         join ledger l on l.subscription_id = s.id
         left join pickup_weeks w on w.product_id = s.product_id and w.week_of = l.pickup_date
        where s.member_id = $1 and s.product_id = $2 and s.status = any($3::text[]) and l.paid_at is not null
        order by s.created_at desc, l.pickup_date
        limit 1`,
      [memberId, productId, statuses],
    );
    const row = found.rows[0];
    if (!row) return null;
    const week = pickupWeek(
      { pickupFirstOffset: row.pickup_first_offset, pickupLastOffset: row.pickup_last_offset },
      row.pickup_date,
      { weekOf: row.pickup_date, closedAt: null, note: null, firstDay: row.first_day, lastDay: row.last_day },
    );
    const newest = (await this.optionsOf([row.id])).get(row.id);
    return {
      confirmation: {
        subscriptionId: row.id,
        pickupDate: row.pickup_date,
        firstDay: week.firstDay,
        lastDay: week.lastDay,
        moved: week.moved,
        chargedDate: row.charged_date,
        firstChargeCents: row.first_charge_cents,
        weeklyCents: row.weekly_cents,
        options: newest?.options ?? [],
        optionsFromWeek: newest?.fromWeek ?? "",
        choices: newest?.choices ?? {},
      },
      status: row.status,
      cancelledAt: row.cancelled_at,
      declinedWeek: row.declined_week,
      needsCard: row.needs_card,
    };
  }

  async cancelSubscription(subscriptionId: string, now: Date): Promise<boolean> {
    if (!UUID_SHAPE.test(subscriptionId)) return false;
    const { rowCount } = await this.db.query("update subscriptions set status = 'cancelled', cancelled_at = $2 where id = $1 and status = 'active'", [subscriptionId, now]);
    return rowCount === 1;
  }

  async listChangedWeeks(productId: string, from: string): Promise<ChangedWeek[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    const { rows } = await this.db.query<{
      week_of: string;
      closed_at: Date | null;
      note: string | null;
      first_day: string | null;
      last_day: string | null;
    }>(
      `select to_char(week_of, 'YYYY-MM-DD') as week_of, closed_at, note,
              to_char(first_day, 'YYYY-MM-DD') as first_day, to_char(last_day, 'YYYY-MM-DD') as last_day
         from pickup_weeks
        where product_id = $1 and week_of >= $2::date
        order by week_of`,
      [productId, from],
    );
    return rows.map((row) => ({ weekOf: row.week_of, closedAt: row.closed_at, note: row.note, firstDay: row.first_day, lastDay: row.last_day }));
  }

  /**
   * An upsert on product and week: every column is replaced, so null reopens a week and clears a note. A week left
   * with nothing on it (not closed, not moved, no note) has no row: no row is an ordinary week (DEC-030).
   */
  async savePickupWeek(productId: string, week: ChangedWeek): Promise<void> {
    if (week.closedAt === null && week.note === null && week.firstDay === null && week.lastDay === null) {
      await this.db.query("delete from pickup_weeks where product_id = $1 and week_of = $2::date", [productId, week.weekOf]);
      return;
    }
    await this.db.query(
      `insert into pickup_weeks (product_id, week_of, closed_at, note, first_day, last_day)
       values ($1, $2::date, $3, $4, $5::date, $6::date)
       on conflict (product_id, week_of) do update
         set closed_at = excluded.closed_at, note = excluded.note, first_day = excluded.first_day, last_day = excluded.last_day`,
      [productId, week.weekOf, week.closedAt, week.note, week.firstDay, week.lastDay],
    );
  }

  /**
   * One transaction under the product row's lock, the lock a signup's confirmation takes after the member's: the
   * week is closed, its closing time and days kept if it already was, and every `paid` ledger row for it gets its
   * week credit. A second close grants nothing new: a week credit is unique by the ledger row it answers for.
   */
  async closePickupWeek(productId: string, weekOf: string, note: string | null, now: Date): Promise<boolean> {
    if (!UUID_SHAPE.test(productId)) return false;
    if (!this.scoped) return this.withActor(null, (repo) => repo.closePickupWeek(productId, weekOf, note, now));
    await this.db.query("select id from products where id = $1 for update", [productId]);
    // Read under the lock, so two closes of one week cannot both find it open.
    const before = await this.db.query<{ closed: boolean }>(
      "select closed_at is not null as closed from pickup_weeks where product_id = $1 and week_of = $2::date",
      [productId, weekOf],
    );
    await this.db.query(
      `insert into pickup_weeks (product_id, week_of, closed_at, note)
       values ($1, $2::date, $3, $4)
       on conflict (product_id, week_of) do update
         set closed_at = coalesce(pickup_weeks.closed_at, excluded.closed_at), note = excluded.note`,
      [productId, weekOf, now, note],
    );
    await this.grantWeekCredits(productId, weekOf, now);
    return before.rows[0]?.closed !== true;
  }

  /**
   * Under the same lock: the week's week credits are deleted (their picks go with them), the closing and the
   * note are cleared, and the row is deleted when nothing is left on it.
   */
  async reopenPickupWeek(productId: string, weekOf: string): Promise<void> {
    if (!UUID_SHAPE.test(productId)) return;
    if (!this.scoped) return this.withActor(null, (repo) => repo.reopenPickupWeek(productId, weekOf));
    await this.db.query("select id from products where id = $1 for update", [productId]);
    await this.db.query(
      `delete from week_credits
        where granted_for in (select l.id from ledger l join subscriptions s on s.id = l.subscription_id
                               where s.product_id = $1 and l.pickup_date = $2::date)`,
      [productId, weekOf],
    );
    await this.db.query("update pickup_weeks set closed_at = null, note = null where product_id = $1 and week_of = $2::date", [productId, weekOf]);
    await this.db.query(
      `delete from pickup_weeks
        where product_id = $1 and week_of = $2::date and closed_at is null and note is null and first_day is null and last_day is null`,
      [productId, weekOf],
    );
  }

  /** The menus (all, or the one with `id`) with their dishes in kind order, newest `updated_at` first. */
  private async readMenus(id: string | null): Promise<Menu[]> {
    const { rows } = await this.db.query<MenuRow>(
      `select m.id, m.name, m.updated_at, ${MENU_DISHES_SQL} as dishes
         from menus m
        where $1::uuid is null or m.id = $1::uuid
        order by m.updated_at desc, m.id`,
      [id],
    );
    return rows.map(menuOf);
  }

  /** Issue 321: every kind of dish, in position order. */
  async listDishKinds(): Promise<DishKind[]> {
    const { rows } = await this.db.query<DishKind>("select id, name, position from dish_kinds order by position");
    return rows;
  }

  /** Issue 140: every menu, newest `updated_at` first. */
  async listMenus(): Promise<Menu[]> {
    return this.readMenus(null);
  }

  async findMenu(id: string): Promise<Menu | null> {
    if (!UUID_SHAPE.test(id)) return null;
    return (await this.readMenus(id))[0] ?? null;
  }

  /** The menu row, a row per dish and a row per swap, in one transaction. */
  async createMenu(input: MenuInput): Promise<Menu> {
    if (!this.scoped) return this.withActor(null, (repo) => repo.createMenu(input));
    const { rows } = await this.db.query<{ id: string }>("insert into menus (name) values ($1) returning id", [input.name]);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("createMenu: the insert returned no id");
    await this.insertMenuDishes(id, input);
    const menu = await this.findMenu(id);
    if (!menu) throw new Error("createMenu: the menu vanished after the insert");
    return menu;
  }

  /** Replaces the name, the dishes and the swaps whole, in one transaction; null, writing nothing, for an unknown id. */
  async saveMenu(id: string, input: MenuInput): Promise<Menu | null> {
    if (!UUID_SHAPE.test(id)) return null;
    if (!this.scoped) return this.withActor(null, (repo) => repo.saveMenu(id, input));
    const { rowCount } = await this.db.query("update menus set name = $2, updated_at = now() where id = $1", [id, input.name]);
    if (rowCount !== 1) return null;
    await this.db.query("delete from menu_swaps where menu_id = $1", [id]);
    await this.db.query("delete from menu_dishes where menu_id = $1", [id]);
    await this.insertMenuDishes(id, input);
    return this.findMenu(id);
  }

  /** The menu's dish rows, then its swap rows, which reference them. */
  private async insertMenuDishes(menuId: string, input: MenuInput): Promise<void> {
    if (input.dishes.length === 0) return;
    await this.db.query("insert into menu_dishes (menu_id, kind_id, name) select $1, k, n from unnest($2::uuid[], $3::text[]) as x(k, n)", [
      menuId,
      input.dishes.map((dish) => dish.kindId),
      input.dishes.map((dish) => dish.name),
    ]);
    const swaps = input.dishes.flatMap((dish) => Object.entries(dish.swaps).map(([optionId, name]) => ({ kindId: dish.kindId, optionId, name })));
    if (swaps.length === 0) return;
    await this.db.query("insert into menu_swaps (menu_id, kind_id, option_id, name) select $1, k, o, n from unnest($2::uuid[], $3::uuid[], $4::text[]) as x(k, o, n)", [
      menuId,
      swaps.map((swap) => swap.kindId),
      swaps.map((swap) => swap.optionId),
      swaps.map((swap) => swap.name),
    ]);
  }

  /** Week key → menu id, for the product's weeks from `from` on. */
  async listWeekMenus(productId: string, from: string): Promise<Map<string, string>> {
    if (!UUID_SHAPE.test(productId)) return new Map();
    const { rows } = await this.db.query<{ week_of: string; menu_id: string }>(
      `select to_char(week_of, 'YYYY-MM-DD') as week_of, menu_id from week_menus where product_id = $1 and week_of >= $2::date`,
      [productId, from],
    );
    return new Map(rows.map((row) => [row.week_of, row.menu_id]));
  }

  /** An upsert on product and week; null deletes the row. False, writing nothing, for a menu that is not there. */
  async assignWeekMenu(productId: string, weekOf: string, menuId: string | null): Promise<boolean> {
    if (!UUID_SHAPE.test(productId)) return false;
    if (menuId === null) {
      await this.db.query("delete from week_menus where product_id = $1 and week_of = $2::date", [productId, weekOf]);
      return true;
    }
    if (!UUID_SHAPE.test(menuId)) return false;
    const { rowCount } = await this.db.query(
      `insert into week_menus (product_id, week_of, menu_id)
       select $1, $2::date, m.id from menus m where m.id = $3
       on conflict (product_id, week_of) do update set menu_id = excluded.menu_id`,
      [productId, weekOf, menuId],
    );
    return rowCount === 1;
  }

  /** Issue 243: the menu of each of the product's `weekOfs` as it is now, and when its email went out, in one trip; a week with none is absent. */
  async findWeekMenus(productId: string, weekOfs: string[]): Promise<Map<string, { menu: Menu; sentAt: Date | null }>> {
    const found = new Map<string, { menu: Menu; sentAt: Date | null }>();
    if (!UUID_SHAPE.test(productId) || weekOfs.length === 0) return found;
    const { rows } = await this.db.query<MenuRow & { week_of: string; sent_at: Date | null }>(
      `select to_char(w.week_of, 'YYYY-MM-DD') as week_of, w.sent_at, m.id, m.name, m.updated_at, ${MENU_DISHES_SQL} as dishes
         from week_menus w
         join menus m on m.id = w.menu_id
        where w.product_id = $1 and w.week_of = any($2::date[])`,
      [productId, weekOfs],
    );
    for (const row of rows) found.set(row.week_of, { menu: menuOf(row), sentAt: row.sent_at });
    return found;
  }

  /** Issue 141: the week's menu as it is now, and when its email went out; null for a week with none. */
  async findWeekMenu(productId: string, weekOf: string): Promise<{ menu: Menu; sentAt: Date | null } | null> {
    return (await this.findWeekMenus(productId, [weekOf])).get(weekOf) ?? null;
  }

  /** Issue 141: stamps the week's menu sent at `now`; true only when it held a menu not yet stamped. */
  async markWeekMenuSent(productId: string, weekOf: string, now: Date): Promise<boolean> {
    if (!UUID_SHAPE.test(productId)) return false;
    const { rowCount } = await this.db.query(
      "update week_menus set sent_at = $3::timestamptz where product_id = $1 and week_of = $2::date and sent_at is null",
      [productId, weekOf, now],
    );
    return rowCount === 1;
  }

  /** Issue 141: a `paid` or `declined` row of the week for each subscription of the product, oldest subscription first, with the picks `rowPicks` holds. */
  async listWeekMade(productId: string, weekOf: string): Promise<WeekMade[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    const [made, picked] = await Promise.all([
      this.db.query<MemberRow & { subscription_id: string }>(
        `select s.id as subscription_id, ${MEMBER_COLUMNS.split(", ").map((column) => `m.${column}`).join(", ")}
           from subscriptions s
           join members m on m.id = s.member_id
          where s.product_id = $1
            and exists (select 1 from ledger l where l.subscription_id = s.id and l.pickup_date = $2::date and l.status in ('paid', 'declined'))
          order by s.created_at, s.id`,
        [productId, weekOf],
      ),
      this.db.query<{ subscription_id: string; type_name: string; option_name: string }>(
        `select l.subscription_id, t.name as type_name, o.name as option_name
           from ledger l
           join subscriptions s on s.id = l.subscription_id
           join lateral (${rowPicks("l.id")}) picks on true
           join option_types t on t.id = picks.option_type_id
           join options o on o.id = picks.option_id
          where s.product_id = $1 and l.pickup_date = $2::date and l.status in ('paid', 'declined')
          order by t.position, t.name`,
        [productId, weekOf],
      ),
    ]);
    return made.rows.map((row) => ({
      subscriptionId: row.subscription_id,
      member: toMember(row),
      options: picked.rows.filter((option) => option.subscription_id === row.subscription_id).map((option) => ({ typeName: option.type_name, optionName: option.option_name })),
    }));
  }

  async listAdmins(): Promise<Member[]> {
    const { rows } = await this.db.query<MemberRow>(`select ${MEMBER_COLUMNS} from members where role = 'admin' order by created_at, id`);
    return rows.map(toMember);
  }

  /** Issue 141: whether an event of the kind carries `detail.date` equal to the date. */
  async hasEventOn(kind: AuditEventKind, clevelandDate: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      "select exists (select 1 from audit_log where operation = 'event' and event = $1 and detail ->> 'date' = $2) as found",
      [kind, clevelandDate],
    );
    return rows[0]?.found === true;
  }

  /** Issue 296: whether an event of the kind carries `detail.ledgerId` equal to the id. */
  async hasEventForLedger(kind: AuditEventKind, ledgerId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      "select exists (select 1 from audit_log where operation = 'event' and event = $1 and detail ->> 'ledgerId' = $2) as found",
      [kind, ledgerId],
    );
    return rows[0]?.found === true;
  }

  async readSetting(key: string): Promise<string | null> {
    const { rows } = await this.db.query<{ value: string }>("select value from settings where key = $1", [key]);
    return rows[0]?.value ?? null;
  }

  async setMenuEmails(memberId: string, on: boolean): Promise<Member | null> {
    if (!UUID_SHAPE.test(memberId)) return null;
    const { rows } = await this.db.query<MemberRow>(`update members set menu_emails = $2 where id = $1 returning ${MEMBER_COLUMNS}`, [memberId, on]);
    return rows[0] ? toMember(rows[0]) : null;
  }

  /** Issue 315: sets or clears the member's employee mark; null, writing nothing, for an id that is no member's. */
  async setEmployee(memberId: string, on: boolean): Promise<Member | null> {
    if (!UUID_SHAPE.test(memberId)) return null;
    const { rows } = await this.db.query<MemberRow>(`update members set employee = $2 where id = $1 returning ${MEMBER_COLUMNS}`, [memberId, on]);
    return rows[0] ? toMember(rows[0]) : null;
  }

  /**
   * A week credit for each `paid` ledger row of the product's subscriptions for the week that has none, granted at
   * `now`, with a copy of the row's picks beside it (`rowPicks`: DEC-033, and the spent week credit's for a row one paid); with `ledgerId`, for that row alone. The one home for
   * granting, called by closing and by a confirmation that lands after the week closed. The caller holds the
   * product row's lock.
   */
  private async grantWeekCredits(productId: string, weekOf: string, now: Date, ledgerId?: string): Promise<void> {
    const { rows } = await this.db.query<{ id: string }>(
      `insert into week_credits (subscription_id, granted_for, granted_at)
       select l.subscription_id, l.id, $3::timestamptz
         from ledger l join subscriptions s on s.id = l.subscription_id
        where s.product_id = $1 and l.pickup_date = $2::date and l.status = 'paid' and ($4::uuid is null or l.id = $4::uuid)
       on conflict (granted_for) do nothing
       returning id`,
      [productId, weekOf, now, ledgerId ?? null],
    );
    if (rows.length === 0) return;
    await this.db.query(
      `insert into week_credit_options (week_credit_id, option_type_id, option_id)
       select c.id, picks.option_type_id, picks.option_id
         from week_credits c
         join lateral (${rowPicks("c.granted_for")}) picks on true
        where c.id = any($1::uuid[])`,
      [rows.map((row) => row.id)],
    );
  }

  async listWeekCredits(productId: string, weekOf: string): Promise<WeekCredit[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    const { rows } = await this.db.query<{
      id: string;
      subscription_id: string;
      granted_for: string;
      spent_on: string | null;
      granted_at: Date;
      option_ids: string[];
    }>(
      `select c.id, c.subscription_id, c.granted_for, c.spent_on, c.granted_at,
              array(select o.option_id::text from week_credit_options o where o.week_credit_id = c.id) as option_ids
         from week_credits c
         join ledger l on l.id = c.granted_for
         join subscriptions s on s.id = l.subscription_id
        where s.product_id = $1 and l.pickup_date = $2::date
        order by c.granted_at, c.id`,
      [productId, weekOf],
    );
    return rows.map((row) => ({
      id: row.id,
      subscriptionId: row.subscription_id,
      grantedFor: row.granted_for,
      spentOn: row.spent_on,
      grantedAt: row.granted_at,
      optionIds: row.option_ids,
    }));
  }

  async listWeekDue(productId: string, weekOf: string, cutoff: Date): Promise<WeekDue[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    const { rows } = await this.db.query<MemberRow & { subscription_id: string; notice: WeekDue["notice"] }>(
      `select s.id as subscription_id, ${MEMBER_COLUMNS.split(", ").map((column) => `m.${column}`).join(", ")},
              case when exists (select 1 from ledger l where l.subscription_id = s.id and l.pickup_date = $2::date and l.status = 'paid')
                   then 'weekCredit' else 'noCharge' end as notice
         from subscriptions s
         join members m on m.id = s.member_id
        where s.product_id = $1
          and (exists (select 1 from ledger l where l.subscription_id = s.id and l.pickup_date = $2::date and l.status = 'paid')
               or ${dueAsOf("$2", "$3")})
        order by s.created_at, s.id`,
      [productId, weekOf, cutoff],
    );
    return rows.map((row) => ({ subscriptionId: row.subscription_id, member: toMember(row), notice: row.notice }));
  }

  /**
   * One statement: a row, attempt 1, for every subscription of the product due `weekOf` as of `cutoff`, none for a closed
   * week; a subscription already holding a row for the week is left as it is (issue 150). A subscription holding an unspent
   * week credit granted for an earlier week gets its row `paid` at 0 cents, `paid_at` the cutoff, with its oldest such week
   * credit spent on it (by the granted-for week, then the credit's id) whatever its picks sum to; else a comped one
   * (issue 194), or one whose picks in effect for the week (DEC-033) sum to 0 cents, gets the same row, spending nothing; any other gets a `pending` row at
   * the sum. The spend rides on the insert, so a row that conflicts spends nothing. Issue 196: an `active` subscription holding
   * a `declined` row for an earlier week is locked, and gets a `locked` row at 0 cents first of all: before a week credit,
   * which stays unspent, and before the 0-cent rule. A cancelled one holding such a row gets no row. Issue 282: a `prepaid` product's
   * week is never enrolled. Issue 316: the sum an employee's `pending` row is written at has `employeePercent` off it, in
   * integer division (`discountedCents`' rule). Returns what it wrote, by kind.
   */
  async enrolWeek(productId: string, weekOf: string, cutoff: Date, employeePercent: number): Promise<EnrolledWeek> {
    if (!UUID_SHAPE.test(productId)) return { pending: 0, zeroCents: 0, byWeekCredit: [], locked: [] };
    const { rows } = await this.db.query<{ ledger_id: string; member_id: string; status: string; by_credit: boolean }>(
      `with due as (
         select s.id as subscription_id, s.member_id, s.created_at, s.comped, picked.cents,
                ${isEmployeeSql("m")} as employee,
                ${holdsDeclinedRowBefore("$2::date")} as locked,
                (select c.id from week_credits c join ledger granted on granted.id = c.granted_for
                  where c.subscription_id = s.id and c.spent_on is null and granted.pickup_date < $2::date
                  order by granted.pickup_date, c.id limit 1) as credit_id
           from subscriptions s
           join members m on m.id = s.member_id
           cross join lateral (select sum(o.price_cents)::int as cents
                                 from subscription_options so join options o on o.id = so.option_id
                                where so.subscription_id = s.id and ${inEffectFor("$2::date")}) picked
          where s.product_id = $1 and ${dueIgnoringDecline("$2", "$3")}
            and exists (select 1 from products p where p.id = s.product_id and p.billing = 'weekly')
            and (s.status = 'active' or not ${holdsDeclinedRowBefore("$2::date")})
            and not ${weekClosed("s.product_id", "$2::date")}
       ), inserted as (
         insert into ledger (subscription_id, pickup_date, amount_cents, status, attempt, paid_at)
         select subscription_id, $2::date,
                case when locked or credit_id is not null or comped then 0
                     when employee then cents - cents * $4::int / 100
                     else cents end,
                case when locked then 'locked' when credit_id is not null or comped or cents = 0 then 'paid' else 'pending' end,
                1,
                case when not locked and (credit_id is not null or comped or cents = 0) then $3::timestamptz end
           from due
          where locked or credit_id is not null or cents is not null
          order by created_at, subscription_id
         on conflict (subscription_id, pickup_date) do nothing
         returning id, subscription_id, status
       ), spent as (
         update week_credits c set spent_on = inserted.id
           from due join inserted on inserted.subscription_id = due.subscription_id
          where c.id = due.credit_id and c.spent_on is null and not due.locked
         returning inserted.id as ledger_id
       )
       select inserted.id as ledger_id, due.member_id, inserted.status, (inserted.id in (select ledger_id from spent)) as by_credit
         from inserted join due on due.subscription_id = inserted.subscription_id
        order by due.created_at, due.subscription_id`,
      [productId, weekOf, cutoff, employeePercent],
    );
    return {
      pending: rows.filter((row) => row.status === "pending").length,
      zeroCents: rows.filter((row) => row.status === "paid" && !row.by_credit).length,
      byWeekCredit: rows.filter((row) => row.by_credit).map((row) => ({ ledgerId: row.ledger_id, memberId: row.member_id })),
      locked: rows.filter((row) => row.status === "locked").map((row) => ({ ledgerId: row.ledger_id, memberId: row.member_id })),
    };
  }

  /**
   * The product's `pending` rows whose member has a Square customer and whose subscription has a card or whose charge is
   * out (`charge_sent_at` set), a `declined` row whose charge is out (a card update's), and an active subscription's
   * `pending` row with neither (issue 254: the run declines it `NO_CARD`), oldest week first, then the subscription's
   * `created_at`: each with whether its week is closed and its week's last pickup day.
   */
  async listPendingCharges(productId: string): Promise<PendingCharge[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    return this.selectPendingCharges("s.product_id = $1", productId, true);
  }

  /** Issue 145: the subscription's oldest row `listPendingCharges` lists, from its select without its cardless rows; a row whose charge is out comes first. */
  async findPendingCharge(subscriptionId: string): Promise<PendingCharge | null> {
    if (!UUID_SHAPE.test(subscriptionId)) return null;
    return (await this.selectPendingCharges("s.id = $1", subscriptionId, false, true))[0] ?? null;
  }

  /**
   * The one select for the rows a charge is owed on: `pending` with a card or a charge out, `declined` with a charge out, and
   * a Square customer, oldest week first, then the subscription's `created_at`: `where` narrows it by its one parameter,
   * `cardless` adds an active subscription's `pending` row with neither, and `outFirst` puts a row whose charge is out first.
   */
  private async selectPendingCharges(where: string, parameter: string, cardless: boolean, outFirst = false): Promise<PendingCharge[]> {
    const { rows } = await this.db.query<{
      ledger_id: string;
      subscription_id: string;
      status: PendingCharge["subscriptionStatus"];
      member_id: string;
      customer_id: string;
      card_id: string | null;
      charge_sent_at: Date | null;
      amount_cents: number;
      attempt: number;
      pickup_date: string;
      created_at: Date;
      closed: boolean;
      first_day: string | null;
      last_day: string | null;
      pickup_first_offset: number;
      pickup_last_offset: number;
      options: NamedPick[];
    }>(
      `select l.id as ledger_id, s.id as subscription_id, s.status, s.member_id, m.square_customer_id as customer_id,
              s.square_card_id as card_id, l.charge_sent_at, l.amount_cents, l.attempt, to_char(l.pickup_date, 'YYYY-MM-DD') as pickup_date,
              s.created_at, ${weekClosed("s.product_id", "l.pickup_date")} as closed,
              to_char(w.first_day, 'YYYY-MM-DD') as first_day, to_char(w.last_day, 'YYYY-MM-DD') as last_day,
              p.pickup_first_offset, p.pickup_last_offset,
              ${namedPicksFor("s.id", "l.pickup_date")} as options
         from ledger l
         join subscriptions s on s.id = l.subscription_id
         join products p on p.id = s.product_id
         join members m on m.id = s.member_id
         left join pickup_weeks w on w.product_id = s.product_id and w.week_of = l.pickup_date
        where ${where} and m.square_customer_id is not null
          and ((l.status = 'pending' and (s.square_card_id is not null or l.charge_sent_at is not null${cardless ? " or s.status = 'active'" : ""}))
               or (l.status = 'declined' and l.charge_sent_at is not null))
        order by ${outFirst ? "(l.charge_sent_at is null), " : ""}l.pickup_date, s.created_at, l.id`,
      [parameter],
    );
    return rows.map((row) => ({
      ledgerId: row.ledger_id,
      subscriptionId: row.subscription_id,
      subscriptionStatus: row.status,
      memberId: row.member_id,
      customerId: row.customer_id,
      cardId: row.card_id,
      chargeSentAt: row.charge_sent_at,
      amountCents: row.amount_cents,
      attempt: row.attempt,
      pickupDate: row.pickup_date,
      createdAt: row.created_at,
      closed: row.closed,
      lastPickupDay: pickupWeek(
        { pickupFirstOffset: row.pickup_first_offset, pickupLastOffset: row.pickup_last_offset },
        row.pickup_date,
        { weekOf: row.pickup_date, closedAt: null, note: null, firstDay: row.first_day, lastDay: row.last_day },
      ).lastDay,
      options: row.options,
    }));
  }

  /** Deletes the row when it is `pending`, its subscription is not `pending` and its week is closed. The date condition is the run's. */
  async dropClosedWeekRow(ledgerId: string): Promise<boolean> {
    if (!UUID_SHAPE.test(ledgerId)) return false;
    const { rowCount } = await this.db.query(
      `delete from ledger l using subscriptions s
        where l.id = $1 and s.id = l.subscription_id and l.status = 'pending' and s.status <> 'pending'
          and ${weekClosed("s.product_id", "l.pickup_date")}`,
      [ledgerId],
    );
    return rowCount === 1;
  }

  /**
   * Issue 145, issue 254: a card update's claim, under the member row's lock (`cardUpdateRefusal`: `inactive`, then `out`
   * with the row whose charge is out, then `busy`); else the oldest open week's `declined` row, when there is one, gets its
   * attempt bumped and its charge marked sent at `now` and stays `declined`, as `claimed`; else `nothing_owed`. It writes no
   * card and deletes no row.
   */
  async claimCardUpdate(subscriptionId: string, now: Date): Promise<CardUpdateClaim> {
    if (!UUID_SHAPE.test(subscriptionId)) return { kind: "inactive" };
    if (!this.scoped) return this.withActor(null, (repo) => repo.claimCardUpdate(subscriptionId, now));
    const refusal = await this.cardUpdateRefusal(subscriptionId);
    if (refusal === "out") {
      const charge = await this.findPendingCharge(subscriptionId);
      if (!charge) throw new Error("The row whose charge is out has no Square customer");
      return { kind: "out", charge };
    }
    if (refusal !== null) return { kind: refusal };
    const { rowCount } = await this.db.query(
      `update ledger set attempt = attempt + 1, charge_sent_at = $2
        where id = (select l.id from ledger l join subscriptions s on s.id = l.subscription_id
                     where l.subscription_id = $1 and l.status = 'declined' and not ${weekClosed("s.product_id", "l.pickup_date")}
                     order by l.pickup_date, l.id limit 1)
          and status = 'declined'`,
      [subscriptionId, now],
    );
    if (rowCount !== 1) return { kind: "nothing_owed" };
    // The only row with its charge out, since none was held above: the claimed one, as the run lists it.
    const charge = await this.findPendingCharge(subscriptionId);
    if (!charge) throw new Error("The claimed row has no Square customer");
    return { kind: "claimed", charge };
  }

  async findSubscriptionCard(subscriptionId: string): Promise<{ brand: string; last4: string } | null> {
    if (!UUID_SHAPE.test(subscriptionId)) return null;
    const { rows } = await this.db.query<{ card_brand: string | null; card_last4: string | null }>(
      "select card_brand, card_last4 from subscriptions where id = $1",
      [subscriptionId],
    );
    const row = rows[0];
    return row?.card_brand && row.card_last4 ? { brand: row.card_brand, last4: row.card_last4 } : null;
  }

  /** The subscription's `declined` rows, closed weeks' included, oldest week first. */
  async listDeclinedCharges(subscriptionId: string): Promise<DeclinedCharge[]> {
    if (!UUID_SHAPE.test(subscriptionId)) return [];
    const { rows } = await this.db.query<{ ledger_id: string; pickup_date: string; amount_cents: number; attempt: number; closed: boolean }>(
      `select l.id as ledger_id, to_char(l.pickup_date, 'YYYY-MM-DD') as pickup_date, l.amount_cents, l.attempt,
              ${weekClosed("s.product_id", "l.pickup_date")} as closed
         from ledger l join subscriptions s on s.id = l.subscription_id
        where l.subscription_id = $1 and l.status = 'declined'
        order by l.pickup_date, l.id`,
      [subscriptionId],
    );
    return rows.map((row) => ({ ledgerId: row.ledger_id, pickupDate: row.pickup_date, amountCents: row.amount_cents, attempt: row.attempt, closed: row.closed }));
  }

  /** Issue 145: the row, when it is one of the subscription's `paid` rows; null otherwise. */
  async findPaidCharge(subscriptionId: string, ledgerId: string): Promise<{ ledgerId: string; pickupDate: string; amountCents: number } | null> {
    if (!UUID_SHAPE.test(subscriptionId) || !UUID_SHAPE.test(ledgerId)) return null;
    const { rows } = await this.db.query<{ ledger_id: string; pickup_date: string; amount_cents: number }>(
      `select id as ledger_id, to_char(pickup_date, 'YYYY-MM-DD') as pickup_date, amount_cents
         from ledger
        where subscription_id = $1 and status = 'paid' and id = $2`,
      [subscriptionId, ledgerId],
    );
    const row = rows[0];
    return row ? { ledgerId: row.ledger_id, pickupDate: row.pickup_date, amountCents: row.amount_cents } : null;
  }

  async listWeekCounts(productId: string, from: string): Promise<Map<string, { paid: number; weekCredits: number }>> {
    if (!UUID_SHAPE.test(productId)) return new Map();
    const { rows } = await this.db.query<{ week_of: string; paid: number; week_credits: number }>(
      `select to_char(l.pickup_date, 'YYYY-MM-DD') as week_of, count(*)::int as paid, count(c.id)::int as week_credits
         from ledger l
         join subscriptions s on s.id = l.subscription_id
         left join week_credits c on c.granted_for = l.id
        where s.product_id = $1 and l.pickup_date >= $2::date and l.status = 'paid'
        group by l.pickup_date`,
      [productId, from],
    );
    return new Map(rows.map((row) => [row.week_of, { paid: row.paid, weekCredits: row.week_credits }]));
  }

  async listMemberWeeks(subscriptionId: string): Promise<MemberWeeks> {
    if (!UUID_SHAPE.test(subscriptionId)) return { paid: [], weekCredits: [], skipped: [], locked: [], declined: [] };
    const [paid, paidOptions, weekCredits, skipped, locked, declined] = await Promise.all([
      this.db.query<{ week_of: string; amount_cents: number; week_credit: boolean }>(
        `select to_char(pickup_date, 'YYYY-MM-DD') as week_of, amount_cents,
                exists (select 1 from week_credits c where c.spent_on = ledger.id) as week_credit
           from ledger
          where subscription_id = $1 and status = 'paid'
          order by pickup_date`,
        [subscriptionId],
      ),
      this.db.query<{ week_of: string; type_name: string; option_name: string }>(
        `select to_char(l.pickup_date, 'YYYY-MM-DD') as week_of, t.name as type_name, o.name as option_name
           from ledger l
           join lateral (${rowPicks("l.id")}) picks on true
           join option_types t on t.id = picks.option_type_id
           join options o on o.id = picks.option_id
          where l.subscription_id = $1 and l.status = 'paid'
          order by t.position, t.name`,
        [subscriptionId],
      ),
      this.db.query<{ granted_for_week: string }>(
        `select to_char(l.pickup_date, 'YYYY-MM-DD') as granted_for_week
           from week_credits c
           join ledger l on l.id = c.granted_for
          where c.subscription_id = $1 and c.spent_on is null
          order by l.pickup_date, c.id`,
        [subscriptionId],
      ),
      this.db.query<{ week_of: string }>(
        `select to_char(pickup_date, 'YYYY-MM-DD') as week_of
           from ledger
          where subscription_id = $1 and status = 'skipped'
          order by pickup_date`,
        [subscriptionId],
      ),
      this.db.query<{ week_of: string }>(
        `select to_char(pickup_date, 'YYYY-MM-DD') as week_of
           from ledger
          where subscription_id = $1 and status = 'locked'
          order by pickup_date`,
        [subscriptionId],
      ),
      this.db.query<{ week_of: string }>(
        `select to_char(d.pickup_date, 'YYYY-MM-DD') as week_of
           from subscriptions s
           cross join lateral (select declined.pickup_date ${DECLINED_ROWS}) d
          where s.id = $1
          order by d.pickup_date`,
        [subscriptionId],
      ),
    ]);
    return {
      paid: paid.rows.map((row) => ({
        weekOf: row.week_of,
        amountCents: row.amount_cents,
        weekCredit: row.week_credit,
        options: paidOptions.rows.filter((option) => option.week_of === row.week_of).map((option) => ({ typeName: option.type_name, optionName: option.option_name })),
      })),
      weekCredits: weekCredits.rows.map((row) => ({ grantedForWeek: row.granted_for_week })),
      skipped: skipped.rows.map((row) => row.week_of),
      locked: locked.rows.map((row) => row.week_of),
      declined: declined.rows.map((row) => row.week_of),
    };
  }

  async skipWeek(subscriptionId: string, weekOf: string): Promise<boolean> {
    // Checked here, not by catching 22P02 or 23503: a failed query aborts a `withActor` transaction. The `select`
    // makes an unknown subscription insert nothing, and `on conflict do nothing` a week that already has a row.
    if (!UUID_SHAPE.test(subscriptionId)) return false;
    const { rowCount } = await this.db.query(
      `insert into ledger (subscription_id, pickup_date, amount_cents, status)
       select id, $2::date, 0, 'skipped' from subscriptions where id = $1
       on conflict (subscription_id, pickup_date) do nothing`,
      [subscriptionId, weekOf],
    );
    return rowCount === 1;
  }

  async unskipWeek(subscriptionId: string, weekOf: string): Promise<boolean> {
    if (!UUID_SHAPE.test(subscriptionId)) return false;
    const { rowCount } = await this.db.query(
      `delete from ledger where subscription_id = $1 and pickup_date = $2::date and status = 'skipped'`,
      [subscriptionId, weekOf],
    );
    return rowCount === 1;
  }

  /** Issue 243: the set in effect (`inEffectFor`) for each of `weekOfs`, in one trip; a week no set starts on or before is absent. */
  async findOptionsForWeeks(subscriptionId: string, weekOfs: string[]): Promise<Map<string, { typeName: string; optionName: string }[]>> {
    const found = new Map<string, { typeName: string; optionName: string }[]>();
    if (!UUID_SHAPE.test(subscriptionId) || weekOfs.length === 0) return found;
    const { rows } = await this.db.query<{ week_of: string; picks: NamedPick[] }>(
      `select to_char(w.week_of, 'YYYY-MM-DD') as week_of, ${namedPicksFor("$1::uuid", "w.week_of")} as picks
         from unnest($2::date[]) as w(week_of)
        order by w.week_of`,
      [subscriptionId, weekOfs],
    );
    for (const row of rows) {
      if (row.picks.length > 0) found.set(row.week_of, row.picks);
    }
    return found;
  }

  async findOptionsForWeek(subscriptionId: string, weekOf: string): Promise<{ typeName: string; optionName: string }[]> {
    return (await this.findOptionsForWeeks(subscriptionId, [weekOf])).get(weekOf) ?? [];
  }

  /**
   * One transaction under the subscription row's lock: every set from `fromWeek` on is deleted and the new one
   * inserted at it, unless it equals the set in effect for the week before (then it only deletes), and `weekly_cents`
   * is set. The sets ending as they were is "unchanged", and writes nothing, `weekly_cents` included.
   */
  async switchPicks(subscriptionId: string, choices: Record<string, string>, fromWeek: string, weeklyCents: number): Promise<"switched" | "unchanged"> {
    if (!UUID_SHAPE.test(subscriptionId)) return "unchanged";
    if (!this.scoped) return this.withActor(null, (repo) => repo.switchPicks(subscriptionId, choices, fromWeek, weeklyCents));
    const { rows: locked } = await this.db.query("select id from subscriptions where id = $1 for update", [subscriptionId]);
    if (locked.length === 0) return "unchanged";
    const [previous, stored] = await Promise.all([
      this.db.query<{ option_type_id: string; option_id: string }>(
        `select so.option_type_id, so.option_id from subscription_options so
          where so.subscription_id = $1 and ${inEffectFor("$2::date - 7")}`,
        [subscriptionId, fromWeek],
      ),
      this.db.query<{ from_week: string; option_type_id: string; option_id: string }>(
        `select to_char(from_week, 'YYYY-MM-DD') as from_week, option_type_id, option_id from subscription_options
          where subscription_id = $1 and from_week >= $2::date`,
        [subscriptionId, fromWeek],
      ),
    ]);
    const before = Object.fromEntries(previous.rows.map((row) => [row.option_type_id, row.option_id]));
    const insert = previous.rows.length === 0 || !sameChoices(before, choices);
    // What is stored from the switch week on would end as it was when it is exactly the one set to insert, or nothing.
    const storedWeeks = new Set(stored.rows.map((row) => row.from_week));
    const storedChoices = Object.fromEntries(stored.rows.map((row) => [row.option_type_id, row.option_id]));
    const unchanged = insert ? storedWeeks.size === 1 && storedWeeks.has(fromWeek) && sameChoices(storedChoices, choices) : storedWeeks.size === 0;
    if (unchanged) return "unchanged";
    await this.db.query("delete from subscription_options where subscription_id = $1 and from_week >= $2::date", [subscriptionId, fromWeek]);
    if (insert) {
      const typeIds = Object.keys(choices);
      await this.db.query(
        `insert into subscription_options (subscription_id, option_type_id, option_id, from_week)
         select $1, picked.option_type_id, picked.option_id, $4::date from unnest($2::uuid[], $3::uuid[]) as picked (option_type_id, option_id)`,
        [subscriptionId, typeIds, typeIds.map((typeId) => choices[typeId]), fromWeek],
      );
    }
    await this.db.query("update subscriptions set weekly_cents = $2 where id = $1", [subscriptionId, weeklyCents]);
    return "switched";
  }

  /**
   * Issue 142: the week's meals and skips of the product's `active` and `cancelled` subscriptions (a `pending` one's row
   * is a signup in progress). A subscription holding a `paid`, `pending` or `declined` row for the week is a meal, one
   * holding a `skipped` row a skip, one holding a `locked` row (issue 196) neither, and one with no row a meal when it is
   * due the week as of `cutoff` (`dueAsOf`). Each
   * carries its member and its picks, named in option-type position order: the row's (`rowPicks`), else those in effect
   * for the week. Stable by subscription id.
   */
  async listWeekBoxes(productId: string, weekOf: string, cutoff: Date): Promise<WeekBoxes> {
    if (!UUID_SHAPE.test(productId)) return { boxes: [], skips: [] };
    const { rows } = await this.db.query<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string;
      phone: string | null;
      row_id: string | null;
      skipped: boolean;
      week_credit: boolean;
      card_declined: boolean;
    }>(
      `select s.id, m.first_name, m.last_name, m.email, m.phone, wk.id as row_id, coalesce(wk.status = 'skipped', false) as skipped,
              (wk.id is not null and exists (select 1 from week_credits c where c.spent_on = wk.id)) as week_credit,
              ${HOLDS_DECLINED_ROW} as card_declined
         from subscriptions s
         join members m on m.id = s.member_id
         left join ledger wk on wk.subscription_id = s.id and wk.pickup_date = $2::date
        where s.product_id = $1 and s.status in ('active', 'cancelled')
          and wk.status is distinct from 'locked' and (wk.id is not null or ${dueAsOf("$2", "$3")})
        order by s.id`,
      [productId, weekOf, cutoff],
    );
    const { rows: picked } = await this.db.query<{ subscription_id: string; type_name: string; option_name: string }>(
      `select wk.subscription_id, t.name as type_name, o.name as option_name
         from unnest($1::uuid[], $2::uuid[]) as wk (subscription_id, ledger_id)
         join lateral (
           ${rowPicks("wk.ledger_id")}
           union all
           select so.option_type_id, so.option_id from subscription_options so
            where wk.ledger_id is null and so.subscription_id = wk.subscription_id and ${inEffectFor("$3::date")}
         ) picks on true
         join option_types t on t.id = picks.option_type_id
         join options o on o.id = picks.option_id
        order by t.position, t.name`,
      [rows.map((row) => row.id), rows.map((row) => row.row_id), weekOf],
    );
    const lists: WeekBoxes = { boxes: [], skips: [] };
    for (const row of rows) {
      const who = {
        subscriptionId: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email,
        phone: row.phone,
        options: picked.filter((pick) => pick.subscription_id === row.id).map((pick) => ({ typeName: pick.type_name, optionName: pick.option_name })),
      };
      if (row.skipped) lists.skips.push(who);
      else lists.boxes.push({ ...who, weekCredit: row.week_credit, cardDeclined: row.card_declined });
    }
    return lists;
  }

  /**
   * The active and cancelled subscriptions to the product, each with its member and the date its first paid row was
   * paid, in Cleveland. A subscription with no paid row is left out: only a paid row makes one active. `refundOwed`
   * is a cancelled subscription holding a week credit not yet spent; `cardDeclined` an active one holding a declined row. In the order the first payment was made, then by id (issue 263).
   */
  async listSubscribers(productId: string): Promise<Subscriber[]> {
    if (!UUID_SHAPE.test(productId)) return [];
    const { rows } = await this.db.query<{
      id: string;
      member_id: string;
      first_name: string | null;
      last_name: string | null;
      email: string;
      phone: string | null;
      joined: string;
      status: "active" | "cancelled";
      refund_owed: boolean;
      card_declined: boolean;
      employee: boolean;
      role: Role;
      comped: boolean;
    }>(
      `select s.id, s.member_id, m.first_name, m.last_name, m.email, m.phone,
              ${clevelandDay("paid.first_paid_at")} as joined, s.status,
              (s.status = 'cancelled'
                and exists (select 1 from week_credits c where c.subscription_id = s.id and c.spent_on is null)) as refund_owed,
              (s.status = 'active' and ${HOLDS_DECLINED_ROW}) as card_declined,
              m.employee, m.role, s.comped
         from subscriptions s
         join members m on m.id = s.member_id
         join lateral (
           select min(l.paid_at) as first_paid_at from ledger l
            where l.subscription_id = s.id and l.status = 'paid' and l.paid_at is not null
         ) paid on paid.first_paid_at is not null
        where s.product_id = $1 and s.status in ('active', 'cancelled')
        order by paid.first_paid_at, s.id`,
      [productId],
    );
    const options = await this.optionsOf(rows.map((row) => row.id));
    return rows.map((row) => ({
      subscriptionId: row.id,
      memberId: row.member_id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
      options: options.get(row.id)?.options ?? [],
      joinedDate: row.joined,
      status: row.status,
      refundOwed: row.refund_owed,
      cardDeclined: row.card_declined,
      employee: row.employee,
      role: row.role,
      comped: row.comped,
    }));
  }

  /**
   * Issue 263: members with no paid active or cancelled subscription to the product, `listSubscribers`' rule turned over,
   * newest account first, ties on the member's id, descending. Issue 375: an admin is one of them, whatever their role.
   */
  async listUnsubscribedMembers(productId: string): Promise<UnsubscribedMember[]> {
    const { rows } = await this.db.query<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string;
      phone: string | null;
      created: string;
      confirmed: boolean;
      employee: boolean;
      role: Role;
    }>(
      `select m.id, m.first_name, m.last_name, m.email, m.phone,
              ${clevelandDay("m.created_at")} as created, (m.email_confirmed_at is not null) as confirmed,
              m.employee, m.role
         from members m
        where not exists (
            select 1 from subscriptions s
             where s.member_id = m.id and s.product_id = $1 and s.status in ('active', 'cancelled')
               and exists (select 1 from ledger l where l.subscription_id = s.id and l.status = 'paid' and l.paid_at is not null)
          )
        order by m.created_at desc, m.id desc`,
      [UUID_SHAPE.test(productId) ? productId : NO_SUCH_ID],
    );
    return rows.map((row) => ({
      memberId: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
      createdDate: row.created,
      confirmed: row.confirmed,
      employee: row.employee,
      role: row.role,
    }));
  }

  /**
   * The newest set of each subscription, by subscription id: its `from_week`, its options by option type id, and the
   * options named in option-type position order.
   */
  private async optionsOf(subscriptionIds: string[]): Promise<Map<string, { fromWeek: string; choices: Record<string, string>; options: Subscriber["options"] }>> {
    const { rows } = await this.db.query<{ subscription_id: string; from_week: string; option_type_id: string; option_id: string; type_name: string; option_name: string }>(
      `select so.subscription_id, to_char(so.from_week, 'YYYY-MM-DD') as from_week, so.option_type_id, so.option_id,
              t.name as type_name, o.name as option_name
         from subscription_options so
         join option_types t on t.id = so.option_type_id
         join options o on o.id = so.option_id
        where so.subscription_id = any($1::uuid[]) and ${NEWEST_SET}
        order by t.position, t.name`,
      [subscriptionIds],
    );
    const bySubscription = new Map<string, { fromWeek: string; choices: Record<string, string>; options: Subscriber["options"] }>();
    for (const row of rows) {
      const picked = bySubscription.get(row.subscription_id) ?? { fromWeek: row.from_week, choices: {}, options: [] };
      picked.choices[row.option_type_id] = row.option_id;
      picked.options.push({ typeName: row.type_name, optionName: row.option_name });
      bySubscription.set(row.subscription_id, picked);
    }
    return bySubscription;
  }

  async getSignInCode(subjectId: string): Promise<SignInCode | null> {
    const { rows } = await this.db.query<SignInCodeRow>(
      `select member_id, code_hash, created_at, expires_at, attempts, consumed_at, failed_since, failed_in_window,
              link_hash, link_created_at, link_expires_at
         from sign_in_codes where member_id = $1`,
      [subjectId],
    );
    return rows[0] ? toSignInCode(rows[0]) : null;
  }

  async saveSignInCode(
    code: { subjectId: string; codeHash: string; createdAt: Date; expiresAt: Date },
    hold?: SaveHold,
  ): Promise<boolean> {
    // The failure window and the link fields are left alone: a new code resets neither. A hold is
    // part of the statement's `where`, so it is decided in the same atomic step as the write: a
    // concurrent upsert waits on the row, then re-checks the hold against what the first one wrote.
    const params: unknown[] = [code.subjectId, code.codeHash, code.createdAt, code.expiresAt];
    const { rowCount } = await this.db.query(
      `insert into sign_in_codes (member_id, code_hash, created_at, expires_at)
       values ($1, $2, $3, $4)
       on conflict (member_id) do update
         set code_hash = excluded.code_hash,
             created_at = excluded.created_at,
             expires_at = excluded.expires_at,
             attempts = 0,
             consumed_at = null
         ${holdWhere(hold, params)}`,
      params,
    );
    return rowCount === 1;
  }

  async saveSignInLink(
    link: { subjectId: string; linkHash: string; createdAt: Date; expiresAt: Date },
    hold?: SaveHold,
  ): Promise<boolean> {
    const params: unknown[] = [link.subjectId, link.linkHash, link.createdAt, link.expiresAt];
    const { rowCount } = await this.db.query(
      `update sign_in_codes
          set link_hash = $2, link_created_at = $3, link_expires_at = $4
        where member_id = $1
          ${holdWhere(hold, params, "and")}`,
      params,
    );
    return rowCount === 1;
  }

  /** One statement: concurrent redeems of a token queue on the row, and the later finds the link gone. */
  async redeemSignInLink(linkHash: string, now: Date): Promise<string | null> {
    const { rows } = await this.db.query<{ member_id: string }>(
      `update sign_in_codes
          set link_hash = null, link_created_at = null, link_expires_at = null,
              failed_since = null, failed_in_window = 0,
              consumed_at = coalesce(consumed_at, $2::timestamptz)
        where link_hash = $1 and $2::timestamptz < link_expires_at
        returning member_id`,
      [linkHash, now],
    );
    return rows[0]?.member_id ?? null;
  }

  /**
   * One row-locked `update … returning`, so concurrent claims cannot pass a cap together: a waiting
   * update re-reads the row and re-checks its `where` once the lock frees. With a null subject id the
   * same statement runs and matches no row.
   */
  async claimSignInAttempt(
    subjectId: string | null,
    claim: { presentedHash: string; maxAttempts: number; now: Date; windowMs: number; maxFailures: number },
  ): Promise<{ codeHash: string; expiresAt: Date; failedInWindow: number } | null> {
    // "Live": failed_since is set and now < failed_since + windowMs.
    const live = "(failed_since is not null and $3::timestamptz < failed_since + $4::double precision * interval '1 millisecond')";
    const { rows } = await this.db.query<{ code_hash: string; expires_at: Date; failed_in_window: number }>(
      `update sign_in_codes
          set attempts = attempts + 1,
              failed_since = case when code_hash = $2 or ${live} then failed_since else $3::timestamptz end,
              failed_in_window = case when code_hash = $2 then failed_in_window
                                      when ${live} then failed_in_window + 1
                                      else 1 end
        where member_id = $1
          and consumed_at is null
          and attempts < $5
          and not (${live} and failed_in_window >= $6)
        returning code_hash, expires_at, failed_in_window`,
      [subjectId, claim.presentedHash, claim.now, claim.windowMs, claim.maxAttempts, claim.maxFailures],
    );
    return rows[0]
      ? { codeHash: rows[0].code_hash, expiresAt: rows[0].expires_at, failedInWindow: rows[0].failed_in_window }
      : null;
  }

  async consumeSignInCode(subjectId: string, now: Date): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "update sign_in_codes set consumed_at = $2 where member_id = $1 and consumed_at is null",
      [subjectId, now],
    );
    return rowCount === 1;
  }

  async incrementRateLimit(bucket: string, key: string, windowStart: Date, expiresAt: Date, now: Date): Promise<number> {
    // Two statements, not one CTE: within one statement the upsert would still see the expired row
    // the delete removes, and count on from it instead of starting at 1.
    await this.db.query("delete from rate_limit_hits where expires_at <= $1", [now]);
    const { rows } = await this.db.query<{ hits: number }>(
      `insert into rate_limit_hits (bucket, key, window_start, expires_at, hits)
       values ($1, $2, $3, $4, 1)
       on conflict (bucket, key, window_start) do update set hits = rate_limit_hits.hits + 1
       returning hits`,
      [bucket, key, windowStart, expiresAt],
    );
    return (rows[0] as { hits: number }).hits;
  }

  /**
   * One statement: insert the row, or take over a held one only if it expired at or before `at`. Two claims at once
   * serialise on the row, and the loser's `where` fails against the winner's committed row, so it gets no row back.
   */
  async claimRunLease(name: string, at: Date, until: Date): Promise<string | null> {
    const { rows } = await this.db.query<{ token: string }>(
      `insert into run_leases (name, token, held_until) values ($1, gen_random_uuid(), $2)
       on conflict (name) do update set token = excluded.token, held_until = excluded.held_until
         where run_leases.held_until <= $3
       returning token::text as token`,
      [name, until, at],
    );
    return rows[0]?.token ?? null;
  }

  async releaseRunLease(name: string, token: string): Promise<void> {
    if (!UUID_SHAPE.test(token)) return;
    await this.db.query(`delete from run_leases where name = $1 and token = $2`, [name, token]);
  }

  /** Writes the event's `audit_log` row through `audit_event()`, which writes event rows and nothing else. */
  async recordEvent(event: AuditEvent): Promise<void> {
    if (event.kind === "rate_limit_refusal") {
      // The row_key is the counter row's primary key, built in SQL from typed parameters.
      await this.db.query(
        `select public.audit_event($1, 'rate_limit_hits',
           jsonb_build_object('bucket', $2::text, 'key', $3::text, 'window_start', $4::timestamptz), null::jsonb)`,
        [event.kind, event.bucket, event.key, event.windowStart],
      );
      return;
    }
    if ("path" in event) {
      // Issue 340: a firing belongs to no member; its row is keyed on the cron path.
      await this.db.query("select public.audit_event($1, 'cron', jsonb_build_object('path', $2::text), $3::jsonb)", [
        event.kind,
        event.path,
        JSON.stringify(event.detail),
      ]);
      return;
    }
    await this.db.query("select public.audit_event($1, 'members', jsonb_build_object('id', $2::text), $3::jsonb)", [
      event.kind,
      event.memberId,
      event.detail === undefined ? null : JSON.stringify(event.detail),
    ]);
  }

  /**
   * One transaction, opened with `haul.actor` set for it alone (DEC-019: inside a transaction, never
   * per connection, so a pooled connection carries it into no one else's request). Every query `fn`
   * makes through the repository it is given runs in it; it commits when `fn` resolves and rolls back
   * when it throws. It does not nest.
   */
  async withActor<T>(actor: Actor, fn: (repo: Repository) => Promise<T>): Promise<T> {
    if (this.scoped) throw new Error("withActor does not nest");
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query("begin");
      await client.query("select set_config('haul.actor', $1, true)", [actorText(actor)]);
      const view: PostgresRepository = Object.create(this);
      view.db = client;
      view.scoped = true;
      const result = await fn(view);
      await client.query("commit");
      return result;
    } catch (error) {
      // A failed rollback leaves the connection in an unknown state: the pool must drop it.
      await client.query("rollback").catch(() => {
        broken = true;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
