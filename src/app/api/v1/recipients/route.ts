import { apiError, apiJson, requestId } from "@/lib/server/api-response";
import { requireDemoPrincipal } from "@/lib/server/auth-context";

export const runtime = "nodejs";

type RecipientRow = {
  id: string;
  alias: string;
};

export async function GET() {
  const id = requestId();
  try {
    const { client, principal } = await requireDemoPrincipal("customer");

    const { data, error } = await client
      .from("recipients")
      .select("id, alias")
      .eq("session_id", principal.sessionId)
      .order("alias", { ascending: true });

    if (error) {
      throw error;
    }

    const recipients = ((data ?? []) as RecipientRow[]).map((row) => ({
      id: row.id,
      alias: row.alias,
      verifiedDemoIdentity: true,
    }));

    return apiJson({ recipients }, 200, id);
  } catch (error) {
    return apiError(error, id);
  }
}
