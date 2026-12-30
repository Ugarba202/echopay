import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import {
  DEMO_AGENT_COOKIE,
  DEMO_SESSION_MAX_AGE_SECONDS,
  DemoSessionError,
  createDemoSessionToken,
  hashDemoSessionToken,
} from "@/lib/server/demo-session";

export const runtime = "nodejs";

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge,
    path: "/",
  };
}

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

export async function POST(request: Request) {
  const id = requestId();
  try {
    assertSameOrigin(request);
    const body = await request.json().catch(() => ({}));
    const pairingToken = body?.pairingToken;
    const pairingHash = hashDemoSessionToken(pairingToken);
    const agentToken = createDemoSessionToken();
    const client = getAmplifyServerClient();
    const redeemResponse = await client.rpc("redeem_demo_pairing_token", {
      p_token_hash: pairingHash,
      p_agent_token_hash: hashDemoSessionToken(agentToken),
    });
    if (redeemResponse.error) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "This pairing code is invalid, expired, or already used.",
        401,
      );
    }

    const pairing = firstRow(
      redeemResponse.data as
        | { session_id?: string; agent_id?: string; expires_at?: string }
        | { session_id?: string; agent_id?: string; expires_at?: string }[]
        | null,
    );
    if (!pairing?.session_id || !pairing.agent_id || !pairing.expires_at) {
      throw new Error("The demo pairing token returned no agent scope.");
    }

    const response = apiJson(
      {
        sessionId: pairing.session_id,
        actorId: pairing.agent_id,
        role: "agent",
        expiresAt: pairing.expires_at,
      },
      200,
      id,
    );
    response.cookies.set(DEMO_AGENT_COOKIE, agentToken, cookieOptions(DEMO_SESSION_MAX_AGE_SECONDS));
    return response;
  } catch (error) {
    return apiError(error, id);
  }
}
