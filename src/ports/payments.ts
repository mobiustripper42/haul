import { assertCents } from "../money.js";

/**
 * The payments port (issue 54; DEC-004, DEC-010). Square's customer directory, cards and payments.
 * `FakePayments` is the permanent fake and the test substrate; `SquarePayments` is the real adapter;
 * one contract suite runs against both (`src/adapters/payments-contract.ts`).
 */

export type Customer = {
  id: string;
  email: string | undefined;
  createdAt: Date;
  updatedAt: Date;
  /** The id Haul gave the customer (the member's), when it has one. */
  referenceId?: string;
};

export type Card = { id: string; brand: string; last4: string; expMonth: number; expYear: number };

/** The one line of the order a charge pays: the product, the picks and the week (issue 297). */
export type ChargeLine = { name: string; variation: string; note: string };

/** A decline is a result, not an exception: only `charge` returns one, and only `paid` means paid. */
export type ChargeResult = { outcome: "paid"; paymentId: string } | { outcome: "declined"; code: string; paymentId?: string };

export interface PaymentsPort {
  findCustomersByEmail(email: string): Promise<Customer[]>;
  createCustomer(input: {
    email: string;
    idempotencyKey: string;
    givenName?: string;
    familyName?: string;
    referenceId?: string;
  }): Promise<Customer>;
  saveCard(input: { customerId: string; sourceId: string; idempotencyKey: string; verificationToken?: string }): Promise<Card>;
  /**
   * `sourceId` is a card token or a saved card's id: Square takes both in the same field. `customerInitiated` says
   * who started it: the member present (a token) or the seller (the run, a saved card). Every charge is a payment against
   * an order of one `line`, made under `orderKey`: a row that is unchanged keeps its key, so a week already paid is refused
   * as `OrderAlreadyPaidError`.
   */
  charge(input: {
    customerId: string;
    sourceId: string;
    amountCents: number;
    idempotencyKey: string;
    referenceId?: string;
    customerInitiated: boolean;
    line: ChargeLine;
    orderKey: string;
  }): Promise<ChargeResult>;
  setCustomerReference(input: { customerId: string; referenceId: string }): Promise<void>;
  /** Issue 156: the customer's email, Haul's match key, set to `email`. */
  setCustomerEmail(input: { customerId: string; email: string }): Promise<void>;
  findPaymentByReference(input: { referenceId: string; since: Date }): Promise<{ paymentId: string; amountCents: number } | null>;
}

/** A provider refused a request. `detail` is the provider's text, so keep the message out of logs that outlive the request. */
export class PaymentsError extends Error {
  readonly status: number;
  readonly category: string;
  readonly code: string;
  readonly detail: string;

  constructor(fields: { status: number; category: string; code: string; detail: string }) {
    const named = [fields.category, fields.code].filter((part) => part !== "").join(" ");
    super(`Payments request failed (${fields.status}${named === "" ? "" : ` ${named}`})${fields.detail === "" ? "" : `: ${fields.detail}`}`);
    this.name = "PaymentsError";
    this.status = fields.status;
    this.category = fields.category;
    this.code = fields.code;
    this.detail = fields.detail;
  }
}

/** An idempotency key was reused with different input. */
export class IdempotencyKeyReusedError extends PaymentsError {
  constructor(fields: { status: number; category: string; code: string; detail: string }) {
    super(fields);
    this.name = "IdempotencyKeyReusedError";
  }
}

/**
 * A payment against an order an earlier payment completed (issue 297): the week's payment exists, so it is no refusal
 * (`isRefusedCharge`), and the caller looks the payment up.
 */
export class OrderAlreadyPaidError extends PaymentsError {
  constructor(fields: { status: number; category: string; code: string; detail: string }) {
    super(fields);
    this.name = "OrderAlreadyPaidError";
  }
}

/** Whether `error` is a provider refusing the card itself: the one home for the `PAYMENT_METHOD_ERROR` rule. */
export function isCardRefusal(error: unknown): error is PaymentsError {
  return error instanceof PaymentsError && error.category === "PAYMENT_METHOD_ERROR";
}

const DEAD_TOKEN_CODES = ["CARD_TOKEN_EXPIRED", "CARD_TOKEN_USED", "SOURCE_USED", "SOURCE_EXPIRED"];

/** Whether `error` is Square saying the card token is no longer usable. Square gives these codes no category, so the code alone decides. */
export function isDeadToken(error: unknown): error is PaymentsError {
  return error instanceof PaymentsError && DEAD_TOKEN_CODES.includes(error.code);
}

/**
 * Whether `error` is Square refusing a charge outright, as against an answer that never came and may have charged: a dead
 * token, or an `INVALID_REQUEST_ERROR` with a client status that is not a conflict or a rate limit. A key already used
 * (`IdempotencyKeyReusedError`) is never one: the first charge under it may have been taken. Nor is an order already
 * paid (`OrderAlreadyPaidError`): the payment it stands for was taken.
 */
export function isRefusedCharge(error: unknown): error is PaymentsError {
  if (isDeadToken(error)) return true;
  return (
    error instanceof PaymentsError &&
    !(error instanceof IdempotencyKeyReusedError) &&
    !(error instanceof OrderAlreadyPaidError) &&
    error.category === "INVALID_REQUEST_ERROR" &&
    error.status >= 400 &&
    error.status <= 499 &&
    error.status !== 409 &&
    error.status !== 429
  );
}

export const IDEMPOTENCY_KEY_MAX = 45;
export const REFERENCE_ID_MAX = 40;

function requireText(field: string, value: unknown): void {
  if (typeof value !== "string" || value === "") {
    throw new RangeError(`${field} must be a non-empty string`);
  }
}

/**
 * A browser's card token for `sourceId`. Square's CreatePayment reads `CASH` and `EXTERNAL` as money received
 * outside Square, so a member's request must never carry either: they are refused as a blank one is.
 */
export function requireCardToken(value: unknown): void {
  requireText("sourceId", value);
  if (value === "CASH" || value === "EXTERNAL") {
    throw new RangeError("sourceId must be a card token");
  }
}

function requireLine(value: unknown): void {
  const line = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  requireText("line.name", line.name);
  requireText("line.variation", line.variation);
  requireText("line.note", line.note);
}

function requireReference(value: unknown): void {
  if (typeof value !== "string" || value.length > REFERENCE_ID_MAX) {
    throw new RangeError(`referenceId must be at most ${REFERENCE_ID_MAX} characters`);
  }
}

function requireKey(value: unknown): void {
  if (typeof value !== "string" || value.length < 1 || value.length > IDEMPOTENCY_KEY_MAX) {
    throw new RangeError(`idempotencyKey must be 1 to ${IDEMPOTENCY_KEY_MAX} characters`);
  }
}

function requirePositiveCents(value: unknown): void {
  try {
    assertCents(value as number);
  } catch (error) {
    throw new RangeError(`amountCents must be a positive integer number of cents: ${(error as Error).message}`);
  }
  if ((value as number) <= 0) {
    throw new RangeError(`amountCents must be a positive integer number of cents, got ${value as number}`);
  }
}

/**
 * Both adapters call this first, so a breach is the same `RangeError` from either, naming the port's
 * field (never Square's snake_case) and before any request. `input` is the method's argument; for
 * `findCustomersByEmail` that is `{ email }`.
 */
export function checkPaymentsInput(method: keyof PaymentsPort, input: object): void {
  const fields = input as Record<string, unknown>;
  switch (method) {
    case "findCustomersByEmail":
      requireText("email", fields.email);
      break;
    case "createCustomer":
      requireText("email", fields.email);
      requireKey(fields.idempotencyKey);
      if (fields.referenceId !== undefined) requireReference(fields.referenceId);
      break;
    case "setCustomerReference":
      requireText("customerId", fields.customerId);
      requireText("referenceId", fields.referenceId);
      requireReference(fields.referenceId);
      break;
    case "setCustomerEmail":
      requireText("customerId", fields.customerId);
      requireText("email", fields.email);
      break;
    case "saveCard":
      requireText("customerId", fields.customerId);
      requireText("sourceId", fields.sourceId);
      requireKey(fields.idempotencyKey);
      break;
    case "charge":
      requireText("customerId", fields.customerId);
      requireText("sourceId", fields.sourceId);
      requirePositiveCents(fields.amountCents);
      requireKey(fields.idempotencyKey);
      if (fields.referenceId !== undefined) requireReference(fields.referenceId);
      requireLine(fields.line);
      requireText("orderKey", fields.orderKey);
      break;
  }
}
