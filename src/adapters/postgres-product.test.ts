// Issue 55, AC1: findProductByName against real Postgres, in a database of its own: `<test db>_product`,
// created if absent, migrated once, emptied before each test. Without a reachable Postgres it skips
// locally and fails in CI (DEC-014). Issue 56: the signup rows, which need a product, then what only
// Postgres can show: the stored columns, concurrent callers, and who the audit trigger names.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runSeed } from "../../db/seed.js";
import { SEED_DISH_KINDS } from "../menus.js";
import type { Card } from "../ports/payments.js";
import type { Repository } from "../ports/repository.js";
import { SUPPER_CLUB_PRODUCT_NAME, type ProductInput, type ProductWithOptions } from "../products.js";
import { signUp, type SignupDeps } from "../signup.js";
import { FakePayments } from "./fake-payments.js";
import { asAppRole, createPool } from "./pg-connect.js";
import { PostgresRepository } from "./postgres-repository.js";
import { runMenuContract } from "./menu-contract.js";
import { runProductContract } from "./product-contract.js";
import { runSignupContract } from "./signup-contract.js";
import { migrateTestDatabase, requireTestDatabase, TEST_DATABASE_URL } from "./test-database.js";

/** The card Square saved, as the confirm is given it (issue 254): `id` is what `square_card_id` holds. */
const cardOf = (id: string): Card => ({ id, brand: "VISA", last4: "1111", expMonth: 12, expYear: 2030 });

const up = await requireTestDatabase(TEST_DATABASE_URL, { ci: Boolean(process.env.CI) });
const skipped = up ? "" : " — skipped: no Postgres at TEST_DATABASE_URL, run `npm run db:up`";

describe.skipIf(!up)(`AC1 — findProductByName in <test db>_product${skipped}`, () => {
  let url: string;
  let pool: ReturnType<typeof createPool>;
  let repo: PostgresRepository;

  beforeAll(async () => {
    url = await migrateTestDatabase(TEST_DATABASE_URL, "product");
    pool = createPool(url);
    repo = new PostgresRepository(asAppRole(url));
  });

  afterAll(async () => {
    await repo?.close();
    await pool?.end();
  });

  const truncateAll = async (): Promise<void> => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations'",
    );
    await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  };

  /**
   * Inserts the rows, in the order given, and reads the product back. Issue 282: a season field is written only when the
   * input names it, so a product naming none gets the row the table defaults. Issue 283: so are the pickup days.
   */
  const addProduct = async (input: ProductInput): Promise<ProductWithOptions> => {
    const season = Object.entries({
      billing: input.billing,
      last_pickup_date: input.lastPickupDate,
      sales_open: input.salesOpen,
      sales_close: input.salesClose,
      pickup_first_offset: input.pickupFirstOffset,
      pickup_last_offset: input.pickupLastOffset,
    }).filter(([, value]) => value !== undefined);
    const product = await pool.query<{ id: string }>(
      `insert into products (name, cap, first_pickup_date, cutoff_weekday, cutoff_time${season.map(([column]) => `, ${column}`).join("")})
       values ($1, $2, $3, $4, $5${season.map((_, i) => `, $${i + 6}`).join("")}) returning id`,
      [input.name, input.cap, input.firstPickupDate, input.cutoffWeekday, input.cutoffTime, ...season.map(([, value]) => value)],
    );
    for (const type of input.optionTypes) {
      const row = await pool.query<{ id: string }>(
        "insert into option_types (product_id, name, position, menu_texts) values ($1, $2, $3, $4) returning id",
        [product.rows[0]?.id, type.name, type.position, type.menuTexts ?? false],
      );
      for (const option of type.options) {
        await pool.query("insert into options (option_type_id, name, price_cents, position, detail) values ($1, $2, $3, $4, $5)", [
          row.rows[0]?.id,
          option.name,
          option.priceCents,
          option.position,
          option.detail ?? null,
        ]);
      }
    }
    const found = await repo.findProductByName(input.name);
    expect(found, `findProductByName found nothing for the rows just inserted for ${input.name}`).not.toBeNull();
    return found as ProductWithOptions;
  };

  runProductContract("postgres", async () => repo, addProduct, truncateAll);
  // Issue 194: a comp is the column db:comp sets; a repository built with the cap's comp option is one more on this
  // database, kept by option and closed with the rest.
  const markComped = async (subscriptionId: string): Promise<void> => {
    await pool.query("update subscriptions set comped = true where id = $1", [subscriptionId]);
  };
  const optioned = new Map<boolean, PostgresRepository>();
  afterAll(async () => {
    for (const built of optioned.values()) await built.close();
  });
  const makeWithOptions = async (options: { compsCountTowardCap: boolean }): Promise<Repository> => {
    const built = optioned.get(options.compsCountTowardCap) ?? new PostgresRepository(asAppRole(url), options);
    optioned.set(options.compsCountTowardCap, built);
    return built;
  };

  runSignupContract("postgres", async () => repo, addProduct, markComped, makeWithOptions, truncateAll);
  /**
   * Issue 321: the kinds of dish, inserted after the truncate as the supper-club seed inserts them (SEED_DISH_KINDS, at
   * positions 1 on), since the in-memory repository starts with them and the menu contract reads both alike.
   */
  const insertKinds = async (): Promise<void> => {
    await pool.query("insert into dish_kinds (name, position) select name, position::int from unnest($1::text[]) with ordinality as k(name, position)", [
      [...SEED_DISH_KINDS],
    ]);
  };
  const truncateWithKinds = async (): Promise<void> => {
    await truncateAll();
    await insertKinds();
  };

  runMenuContract("postgres", async () => repo, addProduct, truncateWithKinds);

  // Issue 140: what only Postgres can show of the menu library: the audit trigger and who it names, and the one
  // marked option type per product.
  describe("issue 140 — the menu tables in Postgres", () => {
    const MENU_BOX: ProductInput = {
      name: SUPPER_CLUB_PRODUCT_NAME,
      cap: 50,
      firstPickupDate: "2027-01-03",
      cutoffWeekday: 1,
      cutoffTime: "24:00:00",
      optionTypes: [
        { name: "How many people", position: 1, options: [{ name: "Portioned for 4", priceCents: 7400, position: 1 }] },
        {
          name: "Which menu",
          position: 2,
          menuTexts: true,
          options: [
            { name: "Standard", priceCents: 0, position: 1 },
            { name: "Vegan", priceCents: 0, position: 2 },
          ],
        },
      ],
    };

    it("AC14, AC10 (issue 321): menus, week_menus, dish_kinds, menu_dishes and menu_swaps carry the audit trigger", async () => {
      const { rows } = await pool.query<{ table_name: string }>(
        `select c.relname as table_name
           from pg_trigger t
           join pg_class c on c.oid = t.tgrelid
           join pg_proc p on p.oid = t.tgfoid
          where p.proname = 'audit_row' and not t.tgisinternal
            and c.relname in ('menus', 'week_menus', 'dish_kinds', 'menu_dishes', 'menu_swaps')
          order by c.relname`,
      );
      expect(rows.map((row) => row.table_name)).toEqual(["dish_kinds", "menu_dishes", "menu_swaps", "menus", "week_menus"]);
    });

    it("AC14: a menu made, saved and put on a week under withActor({ member }) is audited in menus, menu_dishes, menu_swaps and week_menus, every row naming that admin", async () => {
      await truncateWithKinds();
      const product = await addProduct(MENU_BOX);
      const vegan = product.optionTypes[1]?.options[1]?.id ?? "no vegan";
      const [kind] = await repo.listDishKinds();
      const admin = await repo.createMember({ email: "lenny@example.com", role: "admin" });
      const dishes = [{ kindId: kind?.id ?? "no kind", name: "Squash soup", swaps: { [vegan]: "Lentil soup" } }];
      const { rows: before } = await pool.query<{ n: string }>("select coalesce(max(id), 0)::text as n from audit_log");

      const menu = await repo.withActor({ member: admin.id }, (scoped) => scoped.createMenu({ name: "Autumn harvest", dishes }));
      await repo.withActor({ member: admin.id }, (scoped) => scoped.saveMenu(menu.id, { name: "Late autumn", dishes }));
      await repo.withActor({ member: admin.id }, (scoped) => scoped.assignWeekMenu(product.id, "2027-02-14", menu.id));

      const { rows } = await pool.query<{ table_name: string; operation: string; actor: string | null }>(
        "select table_name, operation, actor from audit_log where id > $1::bigint order by id",
        [before[0]?.n ?? "0"],
      );
      expect(new Set(rows.map((row) => row.table_name))).toEqual(new Set(["menus", "menu_dishes", "menu_swaps", "week_menus"]));
      expect(rows.filter((row) => row.actor !== `member:${admin.id}`)).toEqual([]);
    });

    // Issue 321, AC9: a kind is a row, so a sixth is an insert into dish_kinds, and the repository reads it in its
    // position, in the kinds and in a menu's dishes. The in-memory side is the pages' and the email's, through addDishKind.
    it("AC9 (issue 321): a kind inserted at position 6 is listed sixth, and a menu's dish for it reads back after the dishes of the kinds before it", async () => {
      await truncateWithKinds();
      const { rows } = await pool.query<{ id: string }>("insert into dish_kinds (name, position) values ('Dessert', 6) returning id");
      const dessert = rows[0]?.id ?? "no dessert";
      const kinds = await repo.listDishKinds();
      expect(kinds.map((kind) => [kind.name, kind.position])).toEqual([
        ["Protein Main", 1],
        ["Grain or Bread", 2],
        ["Vegetable Side", 3],
        ["Salad", 4],
        ["Soup or Stew", 5],
        ["Dessert", 6],
      ]);
      const first = kinds[0]?.id ?? "no first kind";
      const menu = await repo.createMenu({
        name: "Autumn harvest",
        dishes: [
          { kindId: dessert, name: "Apple cake", swaps: {} },
          { kindId: first, name: "Squash soup", swaps: {} },
        ],
      });
      expect((await repo.findMenu(menu.id))?.dishes.map((dish) => [dish.kind, dish.name])).toEqual([
        ["Protein Main", "Squash soup"],
        ["Dessert", "Apple cake"],
      ]);
    });

    it("AC4: a product has at most one option type marked menu_texts", async () => {
      await truncateAll();
      const product = await addProduct(MENU_BOX);
      await expect(pool.query("update option_types set menu_texts = true where product_id = $1", [product.id])).rejects.toMatchObject({ code: "23505" });
      const other = await addProduct({ ...MENU_BOX, name: "Crate" });
      expect(other.optionTypes.map((type) => type.menuTexts)).toEqual([false, true]);
    });
  });

  it("AC1, AC14 (issue 77): the supper-club seed's product is found by SUPPER_CLUB_PRODUCT_NAME, its pickers in the seed's order", async () => {
    await truncateAll();
    await runSeed("supper-club", url);

    const found = await repo.findProductByName(SUPPER_CLUB_PRODUCT_NAME);
    expect(found).toMatchObject({ name: "Supper Club", cap: 50, firstPickupDate: "2026-10-25", cutoffWeekday: 1, cutoffTime: "24:00:00" });
    expect(found?.optionTypes.map((type) => [type.name, type.options.map((option) => [option.name, option.priceCents])])).toEqual([
      ["How many people", [["Portioned for 4", 7400], ["Portioned for 2", 4200]]],
      ["Which menu", [["Herbivore", 0], ["Omnivore", 0]]],
    ]);
  });

  describe("issue 56 — the signup rows in Postgres", () => {
    const NOW = new Date("2026-11-06T15:00:00.000Z");
    const PAID_AT = new Date("2026-11-06T15:00:05.000Z");
    /** When a charge started by hand is sent, and a later one. */
    const SENT_AT = new Date("2026-11-06T15:00:02.000Z");
    const LATER_AT = new Date("2026-11-06T15:20:00.000Z");
    const CONSENT = "I agree to a weekly charge of $50 until I cancel, and to the Terms and Privacy Policy.";

    /** A confirmed member, the product and the picks a signup needs. */
    const fixture = async (sizes: ProductInput["optionTypes"][number]["options"] = [{ name: "3–4 people", priceCents: 8000, position: 1 }]) => {
      await truncateAll();
      const product = await addProduct({
        name: SUPPER_CLUB_PRODUCT_NAME,
        cap: 50,
        firstPickupDate: "2027-01-03",
        cutoffWeekday: 1,
        cutoffTime: "24:00:00",
        optionTypes: [
          { name: "How many people?", position: 1, options: sizes },
          { name: "Which menu?", position: 2, options: [{ name: "Vegan", priceCents: 0, position: 1 }] },
        ],
      });
      const member = await repo.createMember({ email: "ada@example.com" });
      await repo.confirmMemberEmail(member.id, NOW);
      const choices = Object.fromEntries(product.optionTypes.map((type) => [type.id, type.options[0]?.id ?? "no option"]));
      const input = {
        memberId: member.id,
        productId: product.id,
        choices,
        firstChargeCents: 8000,
        weeklyCents: 8000,
        pickupDate: "2027-01-03",
        consentText: CONSENT,
        consentAt: NOW,
      };
      return { product, member, choices, input };
    };

    const count = async (table: string): Promise<number> =>
      Number((await pool.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]?.n);

    const mark = async (): Promise<string> =>
      (await pool.query<{ n: string }>("select coalesce(max(id), 0)::text as n from audit_log")).rows[0]?.n ?? "0";

    const auditSince = async (m: string) =>
      (
        await pool.query<{ table_name: string; operation: string; event: string | null; actor: string | null }>(
          "select table_name, operation, event, actor from audit_log where id > $1::bigint order by id",
          [m],
        )
      ).rows;

    const deps = (payments: FakePayments): SignupDeps => ({ repo, payments, now: NOW, clock: () => NOW });

    /** Resolves "waiting" once a query is blocked on a lock in this database, or "no lock" when none has been for a while. */
    const blockedOnALock = async (): Promise<"waiting" | "no lock"> => {
      for (let tries = 0; tries < 50; tries++) {
        const { rows } = await pool.query<{ n: string }>(
          "select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        if (Number(rows[0]?.n) > 0) return "waiting";
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return "no lock";
    };

    /**
     * `stop` is awaited after each of these members' signup saves has committed, before the bind that follows it
     * (`startSignupCharge`), with which save it was: 1 for the first. No lock is held while it waits.
     */
    const stopBeforeBind = (memberIds: string[], stop: (which: number) => Promise<void>): void => {
      const withActor = repo.withActor.bind(repo);
      let saves = 0;
      vi.spyOn(repo, "withActor").mockImplementation(async (actor, fn) => {
        let which = 0;
        const result = await withActor(actor, (scoped) => {
          const save = scoped.savePendingSignup.bind(scoped);
          scoped.savePendingSignup = async (input) => {
            const row = await save(input);
            if (memberIds.includes(input.memberId)) which = ++saves;
            return row;
          };
          return fn(scoped);
        });
        if (which > 0) await stop(which);
        return result;
      });
    };

    it("AC4: the subscription stores the consent wording, the time and the amounts, and the ledger row the amount and pickup date", async () => {
      const { input, member, product } = await fixture();
      await repo.savePendingSignup(input);
      const { rows: subscriptions } = await pool.query(
        "select member_id, product_id, status, consent_text, consent_at, first_charge_cents, weekly_cents from subscriptions",
      );
      expect(subscriptions).toEqual([
        {
          member_id: member.id,
          product_id: product.id,
          status: "pending",
          consent_text: CONSENT,
          consent_at: NOW,
          first_charge_cents: 8000,
          weekly_cents: 8000,
        },
      ]);
      const { rows: ledger } = await pool.query(
        "select to_char(pickup_date, 'YYYY-MM-DD') as pickup_date, amount_cents, status, attempt, square_payment_id, paid_at from ledger",
      );
      expect(ledger).toEqual([{ pickup_date: "2027-01-03", amount_cents: 8000, status: "pending", attempt: 1, square_payment_id: null, paid_at: null }]);
    });

    it("AC4: a save after a decline rewrites the consent wording and time", async () => {
      const { input } = await fixture();
      const first = await repo.savePendingSignup(input);
      await repo.recordSignupDecline(first.ledgerId);
      await repo.savePendingSignup({ ...input, consentText: "New wording.", consentAt: PAID_AT });
      const { rows } = await pool.query("select consent_text, consent_at from subscriptions");
      expect(rows).toEqual([{ consent_text: "New wording.", consent_at: PAID_AT }]);
    });

    it("AC7: each picked option is a subscription_options row", async () => {
      const { input, choices } = await fixture();
      await repo.savePendingSignup(input);
      const { rows } = await pool.query<{ option_type_id: string; option_id: string }>("select option_type_id, option_id from subscription_options");
      expect(Object.fromEntries(rows.map((row) => [row.option_type_id, row.option_id]))).toEqual(choices);
    });

    it("AC8: confirmSignupRows stores the payment id and paid_at, and flips both rows", async () => {
      const { input } = await fixture();
      const signup = await repo.savePendingSignup(input);
      await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
      expect((await pool.query("select status from subscriptions")).rows).toEqual([{ status: "active" }]);
      expect((await pool.query("select status, square_payment_id, paid_at from ledger")).rows).toEqual([
        { status: "paid", square_payment_id: "PAYMENT_1", paid_at: PAID_AT },
      ]);
    });

    it("AC8: the audit trigger records the flip of both rows, and no event row is written", async () => {
      const { input } = await fixture();
      const signup = await repo.savePendingSignup(input);
      const m = await mark();
      await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
      const rows = await auditSince(m);
      expect(rows.map((row) => [row.table_name, row.operation]).sort()).toEqual([
        ["ledger", "update"],
        ["subscriptions", "update"],
      ]);
    });

    it("AC6: a Square customer id belongs to one member", async () => {
      const { member } = await fixture();
      const grace = await repo.createMember({ email: "grace@example.com" });
      await repo.setMemberSquareCustomer(member.id, "CUSTOMER_1");
      await expect(repo.setMemberSquareCustomer(grace.id, "CUSTOMER_1")).rejects.toMatchObject({ code: "23505" });
      expect((await repo.findMemberById(member.id))?.squareCustomerId).toBe("CUSTOMER_1");
    });

    it("AC11: two savePendingSignup calls at once leave one subscription and one ledger row", async () => {
      const { input } = await fixture();
      await Promise.all([repo.savePendingSignup(input), repo.savePendingSignup(input)]);
      expect(await count("subscriptions")).toBe(1);
      expect(await count("ledger")).toBe(1);
    });

    it('AC11: two confirmSignupRows calls at once give one "confirmed" and one "already"', async () => {
      const { input } = await fixture();
      const signup = await repo.savePendingSignup(input);
      const results = await Promise.all([
        repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT),
        repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT),
      ]);
      expect([...results].sort()).toEqual(["already", "confirmed"]);
    });

    it("AC11: a double submit gives one subscription, one ledger row and one charge", async () => {
      const { product, member, choices } = await fixture();
      const payments = new FakePayments();
      const submit = () => signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: "cnon:card-nonce-ok", consentText: CONSENT });
      const results = await Promise.all([submit(), submit()]);
      expect(results.map((result) => result.outcome)).toContain("paid");
      expect(payments.charges).toHaveLength(1);
      expect(await count("subscriptions")).toBe(1);
      expect(await count("ledger")).toBe(1);
    });

    it("AC8: everything a paid signUp writes names the member as its actor, and it records no event", async () => {
      const { product, member, choices } = await fixture();
      const m = await mark();
      const result = await signUp(deps(new FakePayments()), { productId: product.id, memberId: member.id, choices, sourceId: "cnon:card-nonce-ok", consentText: CONSENT });
      expect(result.outcome).toBe("paid");
      const rows = await auditSince(m);
      expect(new Set(rows.map((row) => row.table_name))).toEqual(new Set(["members", "subscriptions", "subscription_options", "ledger"]));
      expect(rows.filter((row) => row.actor !== `member:${member.id}`)).toEqual([]);
      expect(rows.filter((row) => row.operation === "event")).toEqual([]);
    });

    it("AC9: everything a declined signUp writes or records names the member as its actor", async () => {
      const { product, member, choices } = await fixture();
      const payments = new FakePayments();
      payments.declineCard("cnon:card-nonce-ok", "GENERIC_DECLINE");
      const m = await mark();
      const result = await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: "cnon:card-nonce-ok", consentText: CONSENT });
      expect(result.outcome).toBe("declined");
      const rows = await auditSince(m);
      expect(rows.filter((row) => row.event === "card_declined")).toHaveLength(1);
      expect(rows.filter((row) => row.actor !== `member:${member.id}`)).toEqual([]);
    });

    // Issue 254: the stored columns, which the contract cannot see once a row is settled, and who the audit trigger names.
    describe("issue 254 — the moment a charge was sent and the card on real rows", () => {
      const row = async () =>
        (
          await pool.query(
            "select l.status, l.attempt, l.charge_sent_at, s.square_card_id, s.card_brand, s.card_last4 from ledger l join subscriptions s on s.id = l.subscription_id",
          )
        ).rows;
      const started = async () => {
        const { input } = await fixture();
        const signup = await repo.savePendingSignup(input);
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        return signup;
      };

      it("AC2 (issue 254): startSignupCharge writes the moment the charge is sent on the ledger row, and no card", async () => {
        await started();
        expect(await row()).toEqual([{ status: "pending", attempt: 1, charge_sent_at: SENT_AT, square_card_id: null, card_brand: null, card_last4: null }]);
      });

      it("AC3 (issue 254): a confirm with a card leaves no charge out on the row and writes the card's three columns", async () => {
        const signup = await started();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT, cardOf("ccof:card-1"));
        expect(await row()).toEqual([{ status: "paid", attempt: 1, charge_sent_at: null, square_card_id: "ccof:card-1", card_brand: "VISA", card_last4: "1111" }]);
      });

      it("AC4 (issue 254): a confirm with no card leaves no charge out on the row and writes none", async () => {
        const signup = await started();
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect(await row()).toEqual([{ status: "paid", attempt: 1, charge_sent_at: null, square_card_id: null, card_brand: null, card_last4: null }]);
      });

      it("AC5 (issue 254): a decline leaves no charge out on the row", async () => {
        const signup = await started();
        await repo.recordSignupDecline(signup.ledgerId);
        expect(await row()).toEqual([{ status: "declined", attempt: 1, charge_sent_at: null, square_card_id: null, card_brand: null, card_last4: null }]);
      });

      it("AC11 (issue 254): a declined card update's row has no charge out, and the card on file is unchanged", async () => {
        const { input, member } = await fixture();
        await repo.setMemberSquareCustomer(member.id, "CUSTOMER_1");
        const signup = await repo.savePendingSignup(input);
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT, cardOf("ccof:card-1"));
        await pool.query("insert into ledger (subscription_id, pickup_date, amount_cents, status) values ($1, '2027-01-10', 8000, 'declined')", [signup.subscriptionId]);
        const claim = await repo.claimCardUpdate(signup.subscriptionId, SENT_AT);
        expect(claim.kind).toBe("claimed");
        expect((await pool.query("select status, attempt, charge_sent_at from ledger where pickup_date = '2027-01-10'")).rows).toEqual([{ status: "declined", attempt: 2, charge_sent_at: SENT_AT }]);
        if (claim.kind === "claimed") await repo.recordSignupDecline(claim.charge.ledgerId);
        expect((await pool.query("select status, attempt, charge_sent_at from ledger where pickup_date = '2027-01-10'")).rows).toEqual([{ status: "declined", attempt: 2, charge_sent_at: null }]);
        expect((await pool.query("select square_card_id from subscriptions")).rows).toEqual([{ square_card_id: "ccof:card-1" }]);
      });

      it("AC10 (issue 254): a paid card update's row whose card was not saved has no charge out, and the card's three columns are null", async () => {
        const { input, member } = await fixture();
        await repo.setMemberSquareCustomer(member.id, "CUSTOMER_1");
        const signup = await repo.savePendingSignup(input);
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT, cardOf("ccof:card-1"));
        await pool.query("insert into ledger (subscription_id, pickup_date, amount_cents, status) values ($1, '2027-01-10', 8000, 'declined')", [signup.subscriptionId]);
        const claim = await repo.claimCardUpdate(signup.subscriptionId, SENT_AT);
        expect(claim.kind).toBe("claimed");
        if (claim.kind === "claimed") expect(await repo.confirmSignupRows(claim.charge.ledgerId, "PAYMENT_2", 8000, PAID_AT)).toBe("confirmed");
        expect((await pool.query("select status, charge_sent_at from ledger where pickup_date = '2027-01-10'")).rows).toEqual([{ status: "paid", charge_sent_at: null }]);
        expect((await pool.query("select square_card_id, card_brand, card_last4 from subscriptions")).rows).toEqual([{ square_card_id: null, card_brand: null, card_last4: null }]);
      });

      // The rule of each write is src/adapters/signup-contract.ts's; here, two at once on one row.
      it.each<[string, (ledgerId: string, at: Date) => Promise<unknown>]>([
        ["markChargeSent", (ledgerId, at) => repo.markChargeSent(ledgerId, 1, SENT_AT, at)],
        ["restartCharge", (ledgerId, at) => repo.restartCharge(ledgerId, 1, SENT_AT, at)],
      ])("AC23 (issue 254): of two %s calls at once that read the same moment, one writes and the other is null", async (_method, write) => {
        const signup = await started();
        const later = [LATER_AT, new Date(LATER_AT.getTime() + 1000)];
        const answers = await Promise.all(later.map((at) => write(signup.ledgerId, at)));
        expect(answers.filter((answer) => answer !== null)).toHaveLength(1);
        const winner = later[answers.findIndex((answer) => answer !== null)];
        expect((await pool.query("select charge_sent_at from ledger")).rows).toEqual([{ charge_sent_at: winner }]);
      });

      it("AC23 (issue 254): a mark and an abandon at once: one is written, and the other is null", async () => {
        const signup = await started();
        const [marked, abandoned] = await Promise.all([repo.markChargeSent(signup.ledgerId, 1, SENT_AT, LATER_AT), repo.abandonCharge(signup.ledgerId, SENT_AT)]);
        expect([marked, abandoned].filter((answer) => answer !== null)).toHaveLength(1);
        expect((await pool.query("select attempt, charge_sent_at from ledger")).rows).toEqual([
          abandoned === null ? { attempt: 1, charge_sent_at: LATER_AT } : { attempt: 2, charge_sent_at: null },
        ]);
      });

      it("AC23 (issue 254): two submits of two cards at once over a charge that got no answer: one payment, and the row ends paid once", async () => {
        const { product, member, choices } = await fixture();
        const payments = new FakePayments();
        const charge = payments.charge.bind(payments);
        payments.charge = async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        };
        const submit = (sourceId: string) => signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId, consentText: CONSENT });
        expect((await submit("cnon:first")).outcome).toBe("unknown");
        payments.charge = charge;
        const results = await Promise.all([submit("cnon:second"), submit("cnon:third")]);
        expect(results.map((result) => result.outcome)).toContain("paid");
        expect(payments.charges.map((taken) => taken.result.outcome)).toEqual(["paid"]);
        expect((await pool.query("select status, charge_sent_at from ledger")).rows).toEqual([{ status: "paid", charge_sent_at: null }]);
      });

      it("AC17 (issue 254): needsCard reads square_card_id alone: a card whose brand and last four are not stored is a card on file", async () => {
        const { input, member, product } = await fixture();
        const signup = await repo.savePendingSignup(input);
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        expect((await repo.findMemberSubscription(member.id, product.id))?.needsCard).toBe(true);
        await pool.query("update subscriptions set square_card_id = 'ccof:older'");
        expect(await repo.findSubscriptionCard(signup.subscriptionId)).toBeNull();
        expect((await repo.findMemberSubscription(member.id, product.id))?.needsCard).toBe(false);
      });
    });

    describe("AC11 — a second tab, on real rows", () => {
      const FIRST_TAB = "cnon:card-nonce-ok";
      const SECOND_TAB = "cnon:second-tab";

      afterEach(() => {
        vi.restoreAllMocks();
      });

      /** The member has their Square customer, so a tab goes straight from its checks to its save. */
      const withCustomer = async (memberId: string): Promise<FakePayments> => {
        const payments = new FakePayments();
        const { id } = payments.addCustomer({ email: "ada@example.com", createdAt: NOW, updatedAt: NOW });
        await repo.setMemberSquareCustomer(memberId, id);
        return payments;
      };

      it("AC11: a tab whose save lands after the first confirms gets already_subscribed, with no second row or charge", async () => {
        const { product, member, choices } = await fixture();
        const payments = await withCustomer(member.id);
        const submit = (sourceId: string) => signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId, consentText: CONSENT });
        const read = repo.findPendingSignup;
        vi.spyOn(repo, "findPendingSignup").mockImplementationOnce(async function (this: Repository, memberId, productId) {
          const found = await read.call(this, memberId, productId);
          await submit(FIRST_TAB);
          return found;
        });
        const m = await mark();
        expect((await submit(SECOND_TAB)).outcome).toBe("already_subscribed");
        expect(payments.charges).toHaveLength(1);
        expect(await count("subscriptions")).toBe(1);
        expect(await count("ledger")).toBe(1);
        expect((await auditSince(m)).filter((row) => row.event === "already_subscribed")).toHaveLength(1);
      });

      it("AC11: savePendingSignup waits on the member row's lock, and re-checks for an active subscription once it has it", async () => {
        const { input, member } = await fixture();
        const signup = await repo.savePendingSignup(input);
        const holder = await pool.connect();
        try {
          await holder.query("begin");
          await holder.query("select id from members where id = $1 for update", [member.id]);
          const second = repo.savePendingSignup({ ...input, consentText: "The second tab's wording." }).catch(() => null);
          expect(await Promise.race([second.then(() => "landed"), blockedOnALock()])).toBe("waiting");

          // The first tab's confirm commits as the lock frees, so only a check made under the lock can see it.
          await holder.query("update ledger set status = 'paid', square_payment_id = 'PAYMENT_1', paid_at = $2 where id = $1", [signup.ledgerId, PAID_AT]);
          await holder.query("update subscriptions set status = 'active' where id = $1", [signup.subscriptionId]);
          await holder.query("commit");
          await second;
        } finally {
          await holder.query("rollback");
          holder.release();
        }
        expect(await count("subscriptions")).toBe(1);
        expect((await pool.query("select consent_text from subscriptions")).rows).toEqual([{ consent_text: CONSENT }]);
      });

      it("AC11: a rewrite refused over a charge that is out leaves the consent wording, its time and the amounts as they were", async () => {
        const { input } = await fixture();
        const signup = await repo.savePendingSignup(input);
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        await repo.savePendingSignup({ ...input, consentText: "New wording.", consentAt: PAID_AT, firstChargeCents: 100, weeklyCents: 100 }).catch(() => null);
        expect((await pool.query("select consent_text, consent_at, first_charge_cents, weekly_cents from subscriptions")).rows).toEqual([
          { consent_text: CONSENT, consent_at: NOW, first_charge_cents: 8000, weekly_cents: 8000 },
        ]);
      });

      it("AC11: startSignupCharge leaves a subscription that is no longer pending alone", async () => {
        const { input } = await fixture();
        const signup = await repo.savePendingSignup(input);
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        await repo.startSignupCharge(signup.subscriptionId, LATER_AT);
        expect((await pool.query("select charge_sent_at from ledger")).rows).toEqual([{ charge_sent_at: null }]);
      });

      const gate = () => {
        let open = () => {};
        const opened = new Promise<void>((resolve) => {
          open = resolve;
        });
        return { open, opened };
      };

      /**
       * Two tabs with different picks, the order forced so a test fails every run and not only when the timing
       * falls that way: the cheap tab saves and stops; the dear tab rewrites the row and stops, until the
       * promise `stop` returns. So the cheap tab binds and charges the dear tab's picks. `stop` may hold other
       * steps on `payments` too. Each tab stops between its save's commit and its bind (`startSignupCharge`).
       */
      const twoTabs = async (stop: (payments: FakePayments, tabs: { cheapFinished: Promise<void>; dearFinished: Promise<void> }) => Promise<void>) => {
        const { product, member } = await fixture([
          { name: "2 people", priceCents: 5000, position: 1 },
          { name: "3–4 people", priceCents: 8000, position: 2 },
        ]);
        const [size, menu] = product.optionTypes;
        const box = (at: number) => ({ [size?.id ?? "no size"]: size?.options[at]?.id ?? "no option", [menu?.id ?? "no menu"]: menu?.options[0]?.id ?? "no option" });
        const payments = await withCustomer(member.id);

        const cheapAtBind = gate();
        const dearAtBind = gate();
        const cheapDone = gate();
        const dearDone = gate();
        const dearGoesOn = stop(payments, { cheapFinished: cheapDone.opened, dearFinished: dearDone.opened });
        stopBeforeBind([member.id], async (which) => {
          if (which === 1) {
            cheapAtBind.open();
            await dearAtBind.opened;
          } else if (which === 2) {
            dearAtBind.open();
            await dearGoesOn;
          }
        });

        const submit = (at: number, sourceId: string) => signUp(deps(payments), { productId: product.id, memberId: member.id, choices: box(at), sourceId, consentText: CONSENT });
        const cheap = submit(0, FIRST_TAB).finally(cheapDone.open);
        await cheapAtBind.opened;
        const results = await Promise.all([cheap, submit(1, SECOND_TAB).finally(dearDone.open)]);
        return { payments, results, box };
      };

      it("AC11: two tabs with different picks: the charge is the ledger's amount, on the ledger's picks", async () => {
        const { payments, results, box } = await twoTabs((_payments, { cheapFinished }) => cheapFinished);

        const { rows } = await pool.query<{ amount_cents: number; status: string }>("select amount_cents, status from ledger");
        expect(payments.charges.map((request) => request.amountCents)).toEqual(rows.map((row) => row.amount_cents));
        expect(rows).toEqual([{ amount_cents: 8000, status: "paid" }]);
        expect(results.map((result) => result.outcome).sort()).toEqual(["already_subscribed", "paid"]);
        expect(await count("subscriptions")).toBe(1);
        const picked = await pool.query<{ option_id: string }>("select option_id from subscription_options");
        expect(picked.rows.map((row) => row.option_id).sort()).toEqual(Object.values(box(1)).sort());
      });

      it("AC11: a second tab that reaches the row between the charge and the confirm finishes it: both tabs are paid, on one charge", async () => {
        const { payments, results } = await twoTabs((tabPayments, { dearFinished }) => {
          const charged = gate();
          const charge = tabPayments.charge.bind(tabPayments);
          tabPayments.charge = async (request) => {
            const result = await charge(request);
            charged.open();
            await dearFinished;
            return result;
          };
          return charged.opened;
        });

        expect(payments.charges.map((request) => request.amountCents)).toEqual([8000]);
        expect((await pool.query("select amount_cents, status from ledger")).rows).toEqual([{ amount_cents: 8000, status: "paid" }]);
        expect(results.map((result) => result.outcome).sort()).toEqual(["paid", "paid"]);
        // The dear tab confirmed, the cheap tab was held until it had: only the dear tab flipped the rows.
        expect(results.map((result) => result.confirmedNow)).toEqual([false, true]);
        expect(await count("subscriptions")).toBe(1);
      });

      it("AC11: a charge that no longer matches the ledger leaves both rows pending, and the event holds both amounts", async () => {
        const { product, member, choices } = await fixture();
        const payments = new FakePayments();
        const charge = payments.charge.bind(payments);
        payments.charge = async (request) => {
          await pool.query("update ledger set amount_cents = 9000");
          return charge(request);
        };
        const result = await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: FIRST_TAB, consentText: CONSENT });
        expect(result.outcome).toBe("unknown");
        expect(payments.charges.map((request) => request.amountCents)).toEqual([8000]);
        expect((await pool.query("select status from subscriptions")).rows).toEqual([{ status: "pending" }]);
        expect((await pool.query("select status, square_payment_id from ledger")).rows).toEqual([{ status: "pending", square_payment_id: null }]);
        const { rows } = await pool.query<{ detail: object; actor: string }>("select detail, actor from audit_log where event = 'charge_outcome_unknown'");
        expect(rows.map((row) => row.actor)).toEqual([`member:${member.id}`]);
        expect(Object.values(rows[0]?.detail ?? {})).toEqual(expect.arrayContaining([8000, 9000]));
      });
    });

    describe("issue 57 — the cap on real rows", () => {
      const SOURCE = "cnon:card-nonce-ok";
      const OTHER_SOURCE = "cnon:other-card";

      afterEach(() => {
        vi.restoreAllMocks();
      });

      /** The fixture, with the product capped at `cap`. */
      const cappedAt = async (cap: number) => {
        const stocked = await fixture();
        await pool.query("update products set cap = $1", [cap]);
        return stocked;
      };

      /** Another confirmed member. */
      const rival = async () => {
        const { id } = await repo.createMember({ email: "grace@example.com" });
        await repo.confirmMemberEmail(id, NOW);
        return id;
      };

      /** Both members' signups wait between their save and their bind until both are there, so each is past the check before either binds. */
      const meetBeforeBind = (memberIds: string[]): void => {
        let open = () => {};
        const met = new Promise<void>((resolve) => {
          open = resolve;
        });
        stopBeforeBind(memberIds, async (which) => {
          if (which === memberIds.length) open();
          await met;
        });
      };

      const cardsOnFile = async () => (await pool.query<{ square_card_id: string | null }>("select square_card_id from subscriptions")).rows.map((row) => row.square_card_id);

      it("AC1 (issue 57): an active subscription holds one spot, however many ledger rows it has and whatever they say", async () => {
        const { input, product } = await cappedAt(50);
        const signup = await repo.savePendingSignup(input);
        await repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
        await pool.query(
          `insert into ledger (subscription_id, pickup_date, amount_cents, status)
           values ($1, '2027-01-10', 8000, 'declined'), ($1, '2027-01-17', 8000, 'pending')`,
          [signup.subscriptionId],
        );
        expect(await repo.countHeldSpots(product.id)).toBe(1);
      });

      it("AC2 (issue 57): a held spot ten years old is still held, and still fills the cap", async () => {
        const { input, product } = await cappedAt(1);
        const signup = await repo.savePendingSignup(input);
        await repo.startSignupCharge(signup.subscriptionId, SENT_AT);
        await pool.query("update subscriptions set created_at = now() - interval '10 years', consent_at = now() - interval '10 years'");
        expect(await repo.countHeldSpots(product.id)).toBe(1);
        const later = await repo.savePendingSignup({ ...input, memberId: await rival() });
        expect(await repo.startSignupCharge(later.subscriptionId, LATER_AT)).toBe("sold_out");
      });

      it("AC6, AC10 (issue 57): a refusal at the check writes no signup rows, and one sold_out event under the member, keyed on them", async () => {
        const { product, input, member, choices } = await cappedAt(1);
        const held = await repo.savePendingSignup({ ...input, memberId: await rival() });
        await repo.startSignupCharge(held.subscriptionId, SENT_AT);
        const payments = new FakePayments();
        const m = await mark();

        const result = await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: SOURCE, consentText: CONSENT });

        expect(result.outcome).toBe("sold_out");
        expect(await auditSince(m)).toEqual([{ table_name: "members", operation: "event", event: "sold_out", actor: `member:${member.id}` }]);
        expect(await count("subscriptions")).toBe(1);
        expect(await count("ledger")).toBe(1);
        expect(payments.customers).toEqual([]);
      });

      it("AC7, AC10 (issue 57): the last spot going after the check leaves the row with no charge out, charges nothing, and records sold_out under the member", async () => {
        const { product, input, member, choices } = await cappedAt(1);
        const grace = await rival();
        const payments = new FakePayments();
        stopBeforeBind([member.id], async () => {
          const held = await repo.savePendingSignup({ ...input, memberId: grace });
          await repo.startSignupCharge(held.subscriptionId, SENT_AT);
        });
        const m = await mark();

        const result = await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: SOURCE, consentText: CONSENT });

        expect(result.outcome).toBe("sold_out");
        expect(payments.charges).toEqual([]);
        expect(await repo.findPendingSignup(member.id, input.productId)).toMatchObject({ ledgerStatus: "pending", chargeSentAt: null });
        expect((await auditSince(m)).filter((row) => row.event === "sold_out")).toEqual([
          { table_name: "members", operation: "event", event: "sold_out", actor: `member:${member.id}` },
        ]);
      });

      it("AC8 (issue 57): two signups binding for the last spot at once: exactly one pays, the other is sold_out, and one charge is made", async () => {
        const { product, member, choices } = await cappedAt(1);
        const grace = await rival();
        const payments = new FakePayments();
        meetBeforeBind([member.id, grace]);

        const results = await Promise.all([
          signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: SOURCE, consentText: CONSENT }),
          signUp(deps(payments), { productId: product.id, memberId: grace, choices, sourceId: OTHER_SOURCE, consentText: CONSENT }),
        ]);

        expect(results.map((result) => result.outcome).sort()).toEqual(["paid", "sold_out"]);
        expect(payments.charges).toHaveLength(1);
        expect((await pool.query("select status from subscriptions order by status")).rows).toEqual([{ status: "active" }, { status: "pending" }]);
        expect((await cardsOnFile()).filter((card) => card === null)).toHaveLength(1);
      });

      it("AC8 (issue 57): a bind waits on the product row's lock, and counts what committed while it waited", async () => {
        const { input, product } = await cappedAt(1);
        const mine = await repo.savePendingSignup(input);
        const other = await repo.savePendingSignup({ ...input, memberId: await rival() });
        const holder = await pool.connect();
        try {
          await holder.query("begin");
          await holder.query("select id from products where id = $1 for update", [product.id]);
          const bind = repo.startSignupCharge(mine.subscriptionId, LATER_AT);
          expect(await Promise.race([bind.then(() => "landed"), blockedOnALock()])).toBe("waiting");

          // The rival's bind commits as the lock frees, so only a count made under the lock can see it.
          await holder.query("update ledger set charge_sent_at = $2 where subscription_id = $1", [other.subscriptionId, SENT_AT]);
          await holder.query("commit");
          expect(await bind).toBe("sold_out");
        } finally {
          await holder.query("rollback");
          holder.release();
        }
        expect(await repo.findPendingSignup(input.memberId, product.id)).toMatchObject({ ledgerStatus: "pending", chargeSentAt: null });
      });

      it("AC11 (issue 57): a decline at the charge writes the ledger row and its event, nothing else, and another member can then take the spot", async () => {
        const { product, member, choices } = await cappedAt(1);
        const payments = new FakePayments();
        payments.declineCard(SOURCE, "GENERIC_DECLINE");
        const charge = payments.charge.bind(payments);
        let m = "";
        payments.charge = async (request) => {
          m = await mark();
          return charge(request);
        };
        const result = await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: SOURCE, consentText: CONSENT });

        expect(result.outcome).toBe("declined");
        expect((await auditSince(m)).map((row) => [row.table_name, row.operation, row.event])).toEqual([
          ["ledger", "update", null],
          ["members", "event", "card_declined"],
        ]);

        const next = await signUp(deps(payments), { productId: product.id, memberId: await rival(), choices, sourceId: OTHER_SOURCE, consentText: CONSENT });
        expect(next.outcome).toBe("paid");
      });

      it("AC14 (issue 57): a confirm waits on a held product lock and finishes once it is released, so a bind and a confirm never deadlock", async () => {
        const { input, product } = await cappedAt(2);
        const signup = await repo.savePendingSignup(input);
        const other = await repo.savePendingSignup({ ...input, memberId: await rival() });
        const lockWaiters = async (): Promise<number> =>
          Number(
            (
              await pool.query<{ n: string }>(
                "select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
              )
            ).rows[0]?.n,
          );
        const untilWaiting = async (n: number): Promise<number> => {
          for (let tries = 0; tries < 50 && (await lockWaiters()) < n; tries++) await new Promise((resolve) => setTimeout(resolve, 20));
          return lockWaiters();
        };
        const holder = await pool.connect();
        try {
          await holder.query("begin");
          await holder.query("select id from products where id = $1 for update", [product.id]);
          const confirm = repo.confirmSignupRows(signup.ledgerId, "PAYMENT_1", signup.amountCents, PAID_AT);
          expect(await Promise.race([confirm.then(() => "landed"), blockedOnALock()])).toBe("waiting");
          await holder.query("commit");
          expect(await confirm).toBe("confirmed");

          // One member's bind and confirm, both queued behind the product lock: the bind holds the member row and
          // waits on the product, the confirm waits on the member. Member then product in both, so no deadlock.
          await holder.query("begin");
          await holder.query("select id from products where id = $1 for update", [product.id]);
          const bind = repo.startSignupCharge(other.subscriptionId, SENT_AT);
          expect(await untilWaiting(1)).toBe(1);
          const second = repo.confirmSignupRows(other.ledgerId, "PAYMENT_2", other.amountCents, PAID_AT);
          expect(await untilWaiting(2)).toBe(2);
          await holder.query("commit");
          expect(await Promise.all([bind, second])).toEqual([{ amountCents: other.amountCents, attempt: expect.any(Number) }, "confirmed"]);
        } finally {
          await holder.query("rollback");
          holder.release();
        }
      });

      it("AC14 (issue 57): a charge a second submit finishes confirms after the cap is lowered past it", async () => {
        const { input, member, choices, product } = await cappedAt(2);
        const payments = new FakePayments();
        const charge = payments.charge.bind(payments);
        payments.charge = async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        };
        expect((await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: SOURCE, consentText: CONSENT })).outcome).toBe("unknown");
        const other = await repo.savePendingSignup({ ...input, memberId: await rival() });
        await repo.confirmSignupRows(other.ledgerId, "PAYMENT_OTHER", other.amountCents, PAID_AT);
        await pool.query("update products set cap = 1");
        payments.charge = charge;

        expect((await signUp(deps(payments), { productId: product.id, memberId: member.id, choices, sourceId: OTHER_SOURCE, consentText: CONSENT })).outcome).toBe("paid");
        expect(await repo.findActiveSubscription(member.id, product.id)).not.toBeNull();
        expect(await repo.countHeldSpots(product.id)).toBe(2);
      });
    });
  });
});
