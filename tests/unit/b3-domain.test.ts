import assert from "node:assert/strict";
import test from "node:test";
import {
  assertCanTransitionIntent,
  canTransitionIntent,
  computeIdempotencyRequestHash,
  computeQuoteDigest,
  createReviewChallengeToken,
  generateIntentReferenceCode,
  hashReviewChallengeToken,
  isTerminalIntentStatus,
} from "../../src/lib/domain/intent.ts";
import {
  assertSupportedCurrency,
  computeSandboxFeeMinor,
  computeTotalMinor,
  DomainError,
  formatMinorUnits,
  MAX_BIGINT_MINOR,
  parseNonNegativeMinorUnits,
  parsePositiveMinorUnits,
} from "../../src/lib/domain/money.ts";
import { DemoSessionError } from "../../src/lib/server/demo-session.ts";
import { mapRpcError } from "../../src/lib/server/rpc-error.ts";

test("parses positive minor units and rejects floats, negatives, zero, and overflow", () => {
  assert.equal(parsePositiveMinorUnits("300000"), BigInt(300_000));
  assert.equal(parseNonNegativeMinorUnits("0"), BigInt(0));

  for (const invalid of ["0", "-100", "3000.00", "1e5", "abc", "", 5000]) {
    assert.throws(
      () => parsePositiveMinorUnits(invalid),
      (err: unknown) => err instanceof DomainError && err.code === "invalid_amount",
    );
  }

  assert.throws(
    () => parsePositiveMinorUnits("5000001"),
    (err: unknown) => err instanceof DomainError && err.code === "amount_exceeds_demo_limit",
  );

  assert.throws(
    () => parsePositiveMinorUnits("9223372036854775808", { enforceDemoCap: false }),
    (err: unknown) => err instanceof DomainError && err.code === "amount_overflow",
  );
});

test("computes sandbox fees, totals, overflow guard, and integer formatting", () => {
  assert.equal(assertSupportedCurrency("NGN"), "NGN");
  assert.throws(
    () => assertSupportedCurrency("USD"),
    (err: unknown) => err instanceof DomainError && err.code === "unsupported_currency",
  );

  assert.equal(computeSandboxFeeMinor("transfer"), BigInt(1_000));
  assert.equal(computeSandboxFeeMinor("cashout"), BigInt(10_000));
  assert.equal(computeTotalMinor(BigInt(300_000), BigInt(1_000)), BigInt(301_000));

  assert.throws(
    () => computeTotalMinor(MAX_BIGINT_MINOR, BigInt(1)),
    (err: unknown) => err instanceof DomainError && err.code === "amount_overflow",
  );

  assert.equal(formatMinorUnits(BigInt(4_550_000)), "₦45,500.00");
  assert.equal(formatMinorUnits(BigInt(301_000)), "₦3,010.00");
  assert.equal(formatMinorUnits(BigInt(5)), "₦0.05");
  assert.equal(formatMinorUnits(BigInt(-10_000)), "-₦100.00");
});

test("computes deterministic quote digest that changes on any field tamper", () => {
  const base = {
    sessionId: "00000000-0000-0000-0000-000000000001",
    customerId: "00000000-0000-0000-0000-000000000002",
    type: "cashout" as const,
    recipientId: null,
    agentId: "00000000-0000-0000-0000-000000000003",
    amountMinor: "500000",
    feeMinor: "10000",
    currency: "NGN" as const,
    quoteVersion: 1,
  };

  const digest = computeQuoteDigest(base);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, computeQuoteDigest({ ...base }));
  assert.notEqual(digest, computeQuoteDigest({ ...base, amountMinor: "1000000" }));
  assert.notEqual(digest, computeQuoteDigest({ ...base, feeMinor: "20000" }));
  assert.notEqual(digest, computeQuoteDigest({ ...base, quoteVersion: 2 }));
  assert.notEqual(
    digest,
    computeQuoteDigest({ ...base, agentId: "00000000-0000-0000-0000-000000000099" }),
  );
});

test("enforces state machine transitions and terminal immutability", () => {
  assert.equal(canTransitionIntent("CREATED", "REVIEW_READY"), true);
  assert.equal(canTransitionIntent("CREATED", "AWAITING_AGENT"), true);
  assert.equal(canTransitionIntent("AWAITING_AGENT", "REJECTED_MISMATCH"), true);
  assert.equal(canTransitionIntent("REVIEW_READY", "COMMITTED"), true);
  assert.equal(canTransitionIntent("REVIEW_READY", "CANCELLED"), true);
  assert.equal(canTransitionIntent("COMMITTED", "CANCELLED"), false);
  assert.equal(canTransitionIntent("REJECTED_MISMATCH", "REVIEW_READY"), false);
  assert.equal(isTerminalIntentStatus("COMMITTED"), true);
  assert.equal(isTerminalIntentStatus("EXPIRED"), true);
  assert.equal(isTerminalIntentStatus("REVIEW_READY"), false);

  assert.throws(
    () => assertCanTransitionIntent("COMMITTED", "CANCELLED"),
    (err: unknown) => err instanceof DomainError && err.code === "invalid_state_transition" && err.status === 409,
  );
});

test("generates idempotency request hashes, review challenges, and reference codes", () => {
  const hashA = computeIdempotencyRequestHash({ b: 2, a: "one" });
  const hashB = computeIdempotencyRequestHash({ a: "one", b: 2 });
  const hashC = computeIdempotencyRequestHash({ a: "two", b: 2 });
  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashC);

  const challenge = createReviewChallengeToken();
  assert.equal(challenge.length, 43);
  assert.match(hashReviewChallengeToken(challenge), /^[a-f0-9]{64}$/);
  assert.match(generateIntentReferenceCode(), /^EP-[0-9]{4}-[0-9]{4}$/);
});

test("maps PostgreSQL RPC error codes to safe HTTP statuses", () => {
  const insufficient = mapRpcError({ message: "insufficient_balance" });
  assert.ok(insufficient instanceof DomainError);
  assert.equal(insufficient.status, 400);
  assert.equal(insufficient.code, "insufficient_balance");

  const conflict = mapRpcError({ message: "idempotency_key_conflict" });
  assert.ok(conflict instanceof DomainError);
  assert.equal(conflict.status, 409);

  const expired = mapRpcError({ message: "demo_session_expired" });
  assert.ok(expired instanceof DemoSessionError);
  assert.equal(expired.status, 401);

  const quota = mapRpcError({ message: "demo_operation_limit_reached" });
  assert.ok(quota instanceof DemoSessionError);
  assert.equal(quota.status, 429);

  assert.equal(mapRpcError({ message: "unknown_internal_pg_error" }), null);
});
