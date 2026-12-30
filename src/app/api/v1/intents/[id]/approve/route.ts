import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  computeIdempotencyRequestHash,
  hashReviewChallengeToken,
} from "@/lib/domain/intent";
import {
  DomainError,
  formatMinorUnits,
  SANDBOX_CURRENCY,
} from "@/lib/domain/money";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";
import { extractRpcErrorMessage } from "@/lib/server/rpc-error";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

const approveSchema = z.object({
  quoteVersion: z.number().int().positive(),
  quoteDigest: z.string().regex(/^[a-f0-9]{64}$/),
  approvalId: z.string().uuid(),
  reviewChallenge: z.string().min(32).max(128),
  idempotencyKey: z.string().min(16).max(200).optional(),
});

type ApprovalRow = {
  id: string;
  intent_id: string;
  actor_id: string;
  quote_version: number;
  quote_digest: string;
  review_challenge_hash: string;
  consumed_at: string | null;
  expires_at: string;
};

type CommitRow = {
  ledger_transaction_id: string;
  intent_id: string;
  status: string;
  amount_minor: number | string;
  fee_minor: number | string;
  total_minor: number | string;
  currency: string;
  committed_at: string;
};

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const id = requestId();
  try {
    assertSameOrigin(request);
    const { id: intentId } = await context.params;
    if (!uuidSchema.safeParse(intentId).success) {
      throw new DomainError("intent_not_found", "The requested transaction intent was not found.", 404);
    }

    const { client, principal } = await requireDemoPrincipal("customer");

    const rawBody = await request.json().catch(() => null);
    const parsed = approveSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        "invalid_intent_input",
        "Approval requires quoteVersion, quoteDigest, approvalId, and reviewChallenge.",
        400,
      );
    }

    const headerKey = request.headers.get("idempotency-key")?.trim();
    const idempotencyKey = headerKey || parsed.data.idempotencyKey?.trim();
    if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 200) {
      throw new DomainError(
        "idempotency_key_required",
        "An Idempotency-Key header (16 to 200 characters) is required to approve a transaction.",
        400,
      );
    }

    const approvalResponse = await client
      .from("approvals")
      .select(
        "id, intent_id, actor_id, quote_version, quote_digest, review_challenge_hash, consumed_at, expires_at",
      )
      .eq("session_id", principal.sessionId)
      .eq("id", parsed.data.approvalId)
      .eq("intent_id", intentId)
      .eq("actor_id", principal.actorId)
      .maybeSingle();

    if (approvalResponse.error) {
      throw approvalResponse.error;
    }

    const approval = approvalResponse.data as ApprovalRow | null;
    if (!approval) {
      throw new DomainError(
        "invalid_review_challenge",
        "The review confirmation does not match this transaction.",
        403,
      );
    }

    const submittedChallengeHash = hashReviewChallengeToken(parsed.data.reviewChallenge);
    if (!hashesEqual(submittedChallengeHash, approval.review_challenge_hash)) {
      throw new DomainError(
        "invalid_review_challenge",
        "The review confirmation token is invalid.",
        403,
      );
    }

    const requestHash = computeIdempotencyRequestHash({
      intentId,
      quoteVersion: parsed.data.quoteVersion,
      quoteDigest: parsed.data.quoteDigest,
      approvalId: parsed.data.approvalId,
    });

    const executionKey = `exec:${idempotencyKey}`.slice(0, 200);
    const ledgerTransactionId = randomUUID();

    const commitResponse = await client.rpc("commit_sandbox_intent", {
      p_session_id: principal.sessionId,
      p_customer_id: principal.actorId,
      p_intent_id: intentId,
      p_execution_key: executionKey,
      p_quote_version: parsed.data.quoteVersion,
      p_quote_digest: parsed.data.quoteDigest,
      p_approval_id: parsed.data.approvalId,
      p_idempotency_key: idempotencyKey,
      p_request_hash: requestHash,
      p_ledger_transaction_id: ledgerTransactionId,
    });

    if (commitResponse.error) {
      const rpcMessage = extractRpcErrorMessage(commitResponse.error);
      if (rpcMessage?.includes("intent_expired")) {
        // Persist EXPIRED outside the rolled-back commit transaction.
        await client.rpc("mark_intent_expired", {
          p_session_id: principal.sessionId,
          p_intent_id: intentId,
        });
      }
      throw commitResponse.error;
    }

    const committed = firstRow(commitResponse.data as CommitRow | CommitRow[] | null);
    if (!committed) {
      throw new Error("The sandbox ledger commit returned no receipt.");
    }

    const amountMinor = BigInt(committed.amount_minor);
    const feeMinor = BigInt(committed.fee_minor);
    const totalMinor = BigInt(committed.total_minor);

    return apiJson(
      {
        ledgerTransactionId: committed.ledger_transaction_id,
        intentId: committed.intent_id,
        status: committed.status,
        providerStatus: "SIMULATED_COMMITTED",
        cashHandoverStatus: "NOT_REPORTED",
        amountMinor: amountMinor.toString(),
        feeMinor: feeMinor.toString(),
        totalMinor: totalMinor.toString(),
        currency: committed.currency,
        formattedAmount: formatMinorUnits(amountMinor, SANDBOX_CURRENCY),
        formattedFee: formatMinorUnits(feeMinor, SANDBOX_CURRENCY),
        formattedTotal: formatMinorUnits(totalMinor, SANDBOX_CURRENCY),
        committedAt: committed.committed_at,
      },
      200,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
