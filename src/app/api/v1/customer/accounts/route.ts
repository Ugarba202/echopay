import { formatMinorUnits, SANDBOX_CURRENCY } from "@/lib/domain/money";
import { apiError, apiJson, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";

export const runtime = "nodejs";

type AccountRow = {
  id: string;
  kind: string;
  currency: string;
  balance_minor: number | string;
};

export async function GET() {
  const id = requestId();
  try {
    const { client, principal } = await requireDemoPrincipal("customer");

    const { data, error } = await client
      .from("accounts")
      .select("id, kind, currency, balance_minor")
      .eq("session_id", principal.sessionId)
      .eq("owner_id", principal.actorId)
      .eq("kind", "customer");

    if (error) {
      throw error;
    }

    const accounts = ((data ?? []) as AccountRow[]).map((row) => {
      const minor = BigInt(row.balance_minor);
      return {
        id: row.id,
        kind: row.kind,
        currency: row.currency,
        balanceMinor: minor.toString(),
        formattedBalance: formatMinorUnits(minor, SANDBOX_CURRENCY),
      };
    });

    return apiJson({ accounts }, 200, id);
  } catch (error) {
    return apiError(error, id);
  }
}
