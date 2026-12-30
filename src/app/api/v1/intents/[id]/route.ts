import { z } from "zod";
import {
  createReviewChallengeToken,
  hashReviewChallengeToken,
  REVIEW_CHALLENGE_EXPIRY_MINUTES,
} from "@/lib/domain/intent";
import {
  computeTotalMinor,
  DomainError,
  formatMinorUnits,
  SANDBOX_CURRENCY,
} from "@/lib/domain/money";
import { apiError, apiJson, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

type IntentRow = {
  id: string;
  session_id: string;
  customer_id: string;
  type: "transfer" | "cashout";
  recipient_id: string | null;
  agent_id: string | null;
  amount_minor: number | string;
  fee_minor: number | string;
  currency: string;
  quote_version: number;
  quote_digest: string;
  status: string;
  reference_code: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
};

type ChallengeRow = {
  approval_id: string;
  expires_at: string;
};

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const id = requestId();
  try {
    const { id: intentId } = await context.params;
    if (!uuidSchema.safeParse(intentId).success) {
      throw new DomainError("intent_not_found", "The requested transaction intent was not found.", 404);
    }

    const searchParams = new URL(request.url).searchParams;
    const role = searchParams.get("role") === "agent" ? "agent" : "customer";
    const channel = searchParams.get("channel") === "voice-simulator" ? "voice-simulator" : "web";
    const { client, principal } = await requireDemoPrincipal(role);

    const intentResponse = await client
      .from("intents")
      .select(
        "id, session_id, customer_id, type, recipient_id, agent_id, amount_minor, fee_minor, currency, quote_version, quote_digest, status, reference_code, expires_at, created_at, updated_at",
      )
      .eq("session_id", principal.sessionId)
      .eq("id", intentId)
      .maybeSingle();

    if (intentResponse.error) {
      throw intentResponse.error;
    }

    const intent = intentResponse.data as IntentRow | null;
    if (!intent) {
      throw new DomainError("intent_not_found", "The requested transaction intent was not found.", 404);
    }

    if (role === "customer" && intent.customer_id !== principal.actorId) {
      throw new DomainError("intent_not_found", "The requested transaction intent was not found.", 404);
    }

    if (role === "agent" && intent.agent_id !== principal.actorId) {
      throw new DomainError("intent_not_found", "The requested transaction intent was not found.", 404);
    }

    let currentStatus = intent.status;
    if (
      ["CREATED", "AWAITING_AGENT", "REVIEW_READY"].includes(currentStatus) &&
      new Date(intent.expires_at).getTime() <= Date.now()
    ) {
      const expireResponse = await client.rpc("mark_intent_expired", {
        p_session_id: principal.sessionId,
        p_intent_id: intent.id,
      });
      if (!expireResponse.error) {
        currentStatus = "EXPIRED";
      }
    }

    const amountMinor = BigInt(intent.amount_minor);
    const feeMinor = BigInt(intent.fee_minor);
    const totalMinor = computeTotalMinor(amountMinor, feeMinor);

    // Agent receives only the minimum fields needed for cash-out status.
    if (role === "agent") {
      return apiJson(
        {
          intentId: intent.id,
          referenceCode: intent.reference_code,
          type: intent.type,
          status: currentStatus,
          currency: intent.currency,
          expiresAt: intent.expires_at,
        },
        200,
        id,
      );
    }

    let reviewChallenge: { approvalId: string; token: string; expiresAt: string } | null = null;
    if (currentStatus === "REVIEW_READY") {
      const rawChallenge = createReviewChallengeToken();
      const challengeExpiry = new Date(
        Date.now() + REVIEW_CHALLENGE_EXPIRY_MINUTES * 60 * 1000,
      ).toISOString();

      const challengeResponse = await client.rpc("create_review_challenge", {
        p_session_id: principal.sessionId,
        p_customer_id: principal.actorId,
        p_intent_id: intent.id,
        p_channel: channel,
        p_challenge_hash: hashReviewChallengeToken(rawChallenge),
        p_expires_at: challengeExpiry,
      });

      if (challengeResponse.error) {
        throw challengeResponse.error;
      }

      const challengeRow = firstRow(
        challengeResponse.data as ChallengeRow | ChallengeRow[] | null,
      );
      if (challengeRow) {
        reviewChallenge = {
          approvalId: challengeRow.approval_id,
          token: rawChallenge,
          expiresAt: challengeRow.expires_at,
        };
      }
    }

    return apiJson(
      {
        intentId: intent.id,
        referenceCode: intent.reference_code,
        type: intent.type,
        recipientId: intent.recipient_id,
        agentId: intent.agent_id,
        status: currentStatus,
        amountMinor: amountMinor.toString(),
        feeMinor: feeMinor.toString(),
        totalMinor: totalMinor.toString(),
        currency: intent.currency,
        formattedAmount: formatMinorUnits(amountMinor, SANDBOX_CURRENCY),
        formattedFee: formatMinorUnits(feeMinor, SANDBOX_CURRENCY),
        formattedTotal: formatMinorUnits(totalMinor, SANDBOX_CURRENCY),
        quoteVersion: intent.quote_version,
        quoteDigest: intent.quote_digest,
        expiresAt: intent.expires_at,
        reviewChallenge,
      },
      200,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
