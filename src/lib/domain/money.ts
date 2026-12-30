export const SANDBOX_CURRENCY = "NGN" as const;
export type SupportedCurrency = typeof SANDBOX_CURRENCY;

export const MAX_BIGINT_MINOR = BigInt("9223372036854775807");
export const MAX_DEMO_AMOUNT_MINOR = BigInt(5_000_000); // ₦50,000.00 sandbox cap

export const SANDBOX_FEE_SCHEDULE_MINOR = {
  transfer: BigInt(1_000), // ₦10.00
  cashout: BigInt(10_000), // ₦100.00
} as const;

const ZERO_MINOR = BigInt(0);
const MINOR_PER_MAJOR = BigInt(100);

export type IntentType = keyof typeof SANDBOX_FEE_SCHEDULE_MINOR;

const INTEGER_STRING_PATTERN = /^[0-9]+$/;

export type DomainErrorCode =
  | "invalid_amount"
  | "amount_exceeds_demo_limit"
  | "amount_overflow"
  | "unsupported_currency"
  | "fee_mismatch"
  | "invalid_intent_input"
  | "invalid_state_transition"
  | "intent_not_found"
  | "intent_expired"
  | "intent_not_review_ready"
  | "quote_mismatch"
  | "invalid_review_challenge"
  | "approval_expired_or_consumed"
  | "idempotency_key_required"
  | "idempotency_key_conflict"
  | "execution_key_conflict"
  | "insufficient_balance"
  | "receipt_not_available";

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(
    code: DomainErrorCode,
    message: string,
    status = 400,
    retryable = false,
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export function assertSupportedCurrency(value: unknown): SupportedCurrency {
  if (value !== SANDBOX_CURRENCY) {
    throw new DomainError(
      "unsupported_currency",
      `Only ${SANDBOX_CURRENCY} is enabled in this sandbox.`,
      400,
    );
  }
  return SANDBOX_CURRENCY;
}

/**
 * Parses a positive integer minor-unit string (e.g. "500000" for ₦5,000.00).
 * Rejects numbers, decimals, negative values, zero, and values above the
 * sandbox cap or PostgreSQL BIGINT limit.
 */
export function parsePositiveMinorUnits(
  value: unknown,
  options?: { enforceDemoCap?: boolean },
): bigint {
  if (typeof value !== "string" || !INTEGER_STRING_PATTERN.test(value)) {
    throw new DomainError(
      "invalid_amount",
      "Amount must be a positive integer string in minor units.",
      400,
    );
  }

  let parsed: bigint;
  try {
    parsed = BigInt(value);
  } catch {
    throw new DomainError(
      "invalid_amount",
      "Amount could not be parsed as an integer.",
      400,
    );
  }

  if (parsed <= ZERO_MINOR) {
    throw new DomainError(
      "invalid_amount",
      "Amount must be greater than zero.",
      400,
    );
  }

  if (parsed > MAX_BIGINT_MINOR) {
    throw new DomainError(
      "amount_overflow",
      "Amount exceeds the supported integer range.",
      400,
    );
  }

  if (options?.enforceDemoCap !== false && parsed > MAX_DEMO_AMOUNT_MINOR) {
    throw new DomainError(
      "amount_exceeds_demo_limit",
      `Sandbox transactions are capped at ${formatMinorUnits(MAX_DEMO_AMOUNT_MINOR)}.`,
      400,
    );
  }

  return parsed;
}

/**
 * Parses a non-negative integer minor-unit string (e.g. fee values).
 */
export function parseNonNegativeMinorUnits(value: unknown): bigint {
  if (typeof value !== "string" || !INTEGER_STRING_PATTERN.test(value)) {
    throw new DomainError(
      "invalid_amount",
      "Fee must be a non-negative integer string in minor units.",
      400,
    );
  }

  const parsed = BigInt(value);
  if (parsed < ZERO_MINOR || parsed > MAX_BIGINT_MINOR) {
    throw new DomainError(
      "amount_overflow",
      "Fee is outside the supported integer range.",
      400,
    );
  }

  return parsed;
}

export function computeSandboxFeeMinor(type: IntentType): bigint {
  return SANDBOX_FEE_SCHEDULE_MINOR[type];
}

export function computeTotalMinor(amountMinor: bigint, feeMinor: bigint): bigint {
  if (amountMinor < ZERO_MINOR || feeMinor < ZERO_MINOR) {
    throw new DomainError(
      "invalid_amount",
      "Amount and fee must not be negative.",
      400,
    );
  }

  if (amountMinor > MAX_BIGINT_MINOR - feeMinor) {
    throw new DomainError(
      "amount_overflow",
      "Combined amount and fee exceed the supported integer range.",
      400,
    );
  }

  return amountMinor + feeMinor;
}

/**
 * Formats integer minor units to a human-readable currency string using pure
 * integer division/modulo (never floating-point arithmetic).
 */
export function formatMinorUnits(
  minor: bigint,
  currency: SupportedCurrency = SANDBOX_CURRENCY,
): string {
  const negative = minor < ZERO_MINOR;
  const abs = negative ? -minor : minor;
  const major = abs / MINOR_PER_MAJOR;
  const fractional = (abs % MINOR_PER_MAJOR).toString().padStart(2, "0");
  const groupedMajor = major
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const symbol = currency === "NGN" ? "₦" : `${currency} `;
  return `${negative ? "-" : ""}${symbol}${groupedMajor}.${fractional}`;
}
