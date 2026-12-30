import { createHash, randomBytes } from "node:crypto";
import { DomainError, type IntentType, type SupportedCurrency } from "./money.ts";

export const INTENT_EXPIRY_MINUTES = 5;
export const REVIEW_CHALLENGE_EXPIRY_MINUTES = 5;

export type IntentStatus =
  | "CREATED"
  | "AWAITING_AGENT"
  | "REVIEW_READY"
  | "REJECTED_MISMATCH"
  | "APPROVED"
  | "COMMITTED"
  | "EXPIRED"
  | "CANCELLED"
  | "FAILED";

export const TERMINAL_INTENT_STATUSES: ReadonlySet<IntentStatus> = new Set([
  "REJECTED_MISMATCH",
  "COMMITTED",
  "EXPIRED",
  "CANCELLED",
  "FAILED",
]);

const ALLOWED_TRANSITIONS: Record<IntentStatus, ReadonlySet<IntentStatus>> = {
  CREATED: new Set([
    "AWAITING_AGENT",
    "REVIEW_READY",
    "EXPIRED",
    "CANCELLED",
    "FAILED",
  ]),
  AWAITING_AGENT: new Set([
    "REVIEW_READY",
    "REJECTED_MISMATCH",
    "EXPIRED",
    "CANCELLED",
    "FAILED",
  ]),
  REVIEW_READY: new Set([
    "APPROVED",
    "COMMITTED",
    "EXPIRED",
    "CANCELLED",
    "FAILED",
  ]),
  APPROVED: new Set(["COMMITTED", "FAILED"]),
  REJECTED_MISMATCH: new Set(),
  COMMITTED: new Set(),
  EXPIRED: new Set(),
  CANCELLED: new Set(),
  FAILED: new Set(),
};

export function isTerminalIntentStatus(status: IntentStatus): boolean {
  return TERMINAL_INTENT_STATUSES.has(status);
}

export function canTransitionIntent(
  from: IntentStatus,
  to: IntentStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].has(to);
}

export function assertCanTransitionIntent(
  from: IntentStatus,
  to: IntentStatus,
): void {
  if (!canTransitionIntent(from, to)) {
    throw new DomainError(
      "invalid_state_transition",
      `Cannot transition intent from ${from} to ${to}.`,
      409,
    );
  }
}

export type CanonicalQuoteInput = {
  sessionId: string;
  customerId: string;
  type: IntentType;
  recipientId: string | null;
  agentId: string | null;
  amountMinor: string;
  feeMinor: string;
  currency: SupportedCurrency;
  quoteVersion: number;
};

/**
 * Produces a deterministic SHA-256 digest over a versioned canonical quote
 * representation so any change to amount, fee, currency, counterparty, actor,
 * or quote version invalidates approval.
 */
export function computeQuoteDigest(input: CanonicalQuoteInput): string {
  const canonical = JSON.stringify({
    v: 1,
    agentId: input.agentId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    customerId: input.customerId,
    feeMinor: input.feeMinor,
    quoteVersion: input.quoteVersion,
    recipientId: input.recipientId,
    sessionId: input.sessionId,
    type: input.type,
  });

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Computes a deterministic SHA-256 hash over an idempotent operation's payload
 * so reusing an idempotency key with a different payload returns 409 Conflict.
 */
export function computeIdempotencyRequestHash(
  payload: Record<string, string | number | null>,
): string {
  const sortedEntries = Object.keys(payload)
    .sort()
    .map((key) => [key, payload[key]] as const);

  return createHash("sha256")
    .update(JSON.stringify(sortedEntries), "utf8")
    .digest("hex");
}

export function createReviewChallengeToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashReviewChallengeToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Generates an easy-to-read synthetic reference code for cash-out / receipt
 * tracking (e.g. "EP-4821-9034").
 */
export function generateIntentReferenceCode(): string {
  const bytes = randomBytes(4);
  const partA = ((bytes.readUInt16BE(0) % 9000) + 1000).toString();
  const partB = ((bytes.readUInt16BE(2) % 9000) + 1000).toString();
  return `EP-${partA}-${partB}`;
}
