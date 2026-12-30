import { z } from "zod";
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

type LedgerTxRow = {
  id: string;
  intent_id: string;
  currency: string;
  committed_at: string;
};

type IntentReceiptRow = {
  id: string;
  customer_id: string;
  type: "transfer" | "cashout";
  amount_minor: number | string;
  fee_minor: number | string;
  currency: string;
  status: string;
  reference_code: string | null;
};

/**
 * Returns an authoritative receipt strictly from a committed ledger transaction.
 * Pending, rejected, expired, or cancelled intents never produce a success receipt.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const id = requestId();
  try {
    const { id: lookupId } = await context.params;
    if (!uuidSchema.safeParse(lookupId).success) {
      throw new DomainError(
        "receipt_not_available",
        "No committed receipt exists for this reference.",
        404,
      );
    }

    const { client, principal } = await requireDemoPrincipal("customer");

    // Allow lookup by either intentId or ledgerTransactionId within the session.
    const txByIntent = await client
      .from("ledger_transactions")
      .select("id, intent_id, currency, committed_at")
      .eq("session_id", principal.sessionId)
      .eq("intent_id", lookupId)
      .maybeSingle();

    if (txByIntent.error) {
      throw txByIntent.error;
    }

    let ledgerTx = txByIntent.data as LedgerTxRow | null;
    if (!ledgerTx) {
      const txById = await client
        .from("ledger_transactions")
        .select("id, intent_id, currency, committed_at")
        .eq("session_id", principal.sessionId)
        .eq("id", lookupId)
        .maybeSingle();
      if (txById.error) {
        throw txById.error;
      }
      ledgerTx = txById.data as LedgerTxRow | null;
    }

    if (!ledgerTx) {
      throw new DomainError(
        "receipt_not_available",
        "No committed receipt exists for this transaction.",
        404,
      );
    }

    const intentResponse = await client
      .from("intents")
      .select("id, customer_id, type, amount_minor, fee_minor, currency, status, reference_code")
      .eq("session_id", principal.sessionId)
      .eq("id", ledgerTx.intent_id)
      .maybeSingle();

    if (intentResponse.error) {
      throw intentResponse.error;
    }

    const intent = intentResponse.data as IntentReceiptRow | null;
    if (!intent || intent.customer_id !== principal.actorId || intent.status !== "COMMITTED") {
      throw new DomainError(
        "receipt_not_available",
        "No committed receipt exists for this transaction.",
        404,
      );
    }

    const amountMinor = BigInt(intent.amount_minor);
    const feeMinor = BigInt(intent.fee_minor);
    const totalMinor = computeTotalMinor(amountMinor, feeMinor);

    return apiJson(
      {
        ledgerTransactionId: ledgerTx.id,
        intentId: intent.id,
        referenceCode: intent.reference_code,
        type: intent.type,
        status: intent.status,
        providerStatus: "SIMULATED_COMMITTED",
        cashHandoverStatus: "NOT_REPORTED",
        amountMinor: amountMinor.toString(),
        feeMinor: feeMinor.toString(),
        totalMinor: totalMinor.toString(),
        currency: ledgerTx.currency,
        formattedAmount: formatMinorUnits(amountMinor, SANDBOX_CURRENCY),
        formattedFee: formatMinorUnits(feeMinor, SANDBOX_CURRENCY),
        formattedTotal: formatMinorUnits(totalMinor, SANDBOX_CURRENCY),
        committedAt: ledgerTx.committed_at,
      },
      200,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
