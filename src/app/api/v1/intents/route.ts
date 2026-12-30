import { z } from "zod";
import {
  computeQuoteDigest,
  generateIntentReferenceCode,
  INTENT_EXPIRY_MINUTES,
} from "@/lib/domain/intent";
import {
  assertSupportedCurrency,
  computeSandboxFeeMinor,
  computeTotalMinor,
  DomainError,
  formatMinorUnits,
  parseNonNegativeMinorUnits,
  parsePositiveMinorUnits,
} from "@/lib/domain/money";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";

export const runtime = "nodejs";

const createIntentSchema = z.object({
  type: z.enum(["transfer", "cashout"]),
  recipientId: z.string().uuid().optional(),
  agentId: z.string().uuid().optional(),
  amountMinor: z.string(),
  expectedFeeMinor: z.string().optional(),
  currency: z.string().default("NGN"),
});

type CreatedIntentRow = {
  intent_id: string;
  reference_code: string | null;
  type: "transfer" | "cashout";
  status: string;
  amount_minor: number | string;
  fee_minor: number | string;
  currency: string;
  quote_version: number;
  quote_digest: string;
  expires_at: string;
  created_at: string;
};

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

export async function POST(request: Request) {
  const id = requestId();
  try {
    assertSameOrigin(request);
    const { client, principal } = await requireDemoPrincipal("customer");

    const rawBody = await request.json().catch(() => null);
    const parsed = createIntentSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        "invalid_intent_input",
        "Transaction intent details are missing or invalid.",
        400,
      );
    }

    const input = parsed.data;
    const currency = assertSupportedCurrency(input.currency);
    const amountMinor = parsePositiveMinorUnits(input.amountMinor);
    const serverFeeMinor = computeSandboxFeeMinor(input.type);

    if (input.expectedFeeMinor !== undefined) {
      const expectedFee = parseNonNegativeMinorUnits(input.expectedFeeMinor);
      if (expectedFee !== serverFeeMinor) {
        throw new DomainError(
          "fee_mismatch",
          `Expected fee does not match the sandbox fee of ${formatMinorUnits(serverFeeMinor, currency)}.`,
          400,
        );
      }
    }

    if (input.type === "transfer" && (!input.recipientId || input.agentId)) {
      throw new DomainError(
        "invalid_intent_input",
        "Transfer intents require a recipientId and must not include agentId.",
        400,
      );
    }

    if (input.type === "cashout" && (!input.agentId || input.recipientId)) {
      throw new DomainError(
        "invalid_intent_input",
        "Cash-out intents require an agentId and must not include recipientId.",
        400,
      );
    }

    const totalMinor = computeTotalMinor(amountMinor, serverFeeMinor);
    const recipientId = input.type === "transfer" ? input.recipientId! : null;
    const agentId = input.type === "cashout" ? input.agentId! : null;
    const quoteDigest = computeQuoteDigest({
      sessionId: principal.sessionId,
      customerId: principal.actorId,
      type: input.type,
      recipientId,
      agentId,
      amountMinor: amountMinor.toString(),
      feeMinor: serverFeeMinor.toString(),
      currency,
      quoteVersion: 1,
    });

    const referenceCode = generateIntentReferenceCode();
    const expiresAt = new Date(Date.now() + INTENT_EXPIRY_MINUTES * 60 * 1000).toISOString();

    const rpcResponse = await client.rpc("create_sandbox_intent", {
      p_session_id: principal.sessionId,
      p_customer_id: principal.actorId,
      p_type: input.type,
      p_recipient_id: recipientId,
      p_agent_id: agentId,
      p_amount_minor: Number(amountMinor),
      p_fee_minor: Number(serverFeeMinor),
      p_currency: currency,
      p_quote_digest: quoteDigest,
      p_reference_code: referenceCode,
      p_expires_at: expiresAt,
    });

    if (rpcResponse.error) {
      throw rpcResponse.error;
    }

    const row = firstRow(rpcResponse.data as CreatedIntentRow | CreatedIntentRow[] | null);
    if (!row) {
      throw new Error("The transaction intent was not returned by the database.");
    }

    return apiJson(
      {
        intentId: row.intent_id,
        referenceCode: row.reference_code,
        type: row.type,
        status: row.status,
        amountMinor: amountMinor.toString(),
        feeMinor: serverFeeMinor.toString(),
        totalMinor: totalMinor.toString(),
        currency: row.currency,
        formattedAmount: formatMinorUnits(amountMinor, currency),
        formattedFee: formatMinorUnits(serverFeeMinor, currency),
        formattedTotal: formatMinorUnits(totalMinor, currency),
        quoteVersion: row.quote_version,
        quoteDigest: row.quote_digest,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      },
      201,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
