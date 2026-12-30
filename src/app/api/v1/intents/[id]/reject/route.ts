import { z } from "zod";
import { DomainError } from "@/lib/domain/money";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

type RejectRow = {
  intent_id: string;
  status: string;
  updated_at: string;
};

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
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
    const body = await request.json().catch(() => ({}));
    const reasonCode =
      typeof body?.reasonCode === "string" && /^[A-Z0-9_]{3,60}$/.test(body.reasonCode)
        ? body.reasonCode
        : "CUSTOMER_CANCELLED";

    const rejectResponse = await client.rpc("reject_sandbox_intent", {
      p_session_id: principal.sessionId,
      p_customer_id: principal.actorId,
      p_intent_id: intentId,
      p_reason_code: reasonCode,
    });

    if (rejectResponse.error) {
      throw rejectResponse.error;
    }

    const row = firstRow(rejectResponse.data as RejectRow | RejectRow[] | null);
    if (!row) {
      throw new Error("The rejection did not return an updated intent.");
    }

    return apiJson(
      {
        intentId: row.intent_id,
        status: row.status,
        updatedAt: row.updated_at,
      },
      200,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
