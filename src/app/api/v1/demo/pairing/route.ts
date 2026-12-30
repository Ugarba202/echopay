import { cookies } from "next/headers";
import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import {
  DEMO_SESSION_COOKIE,
  DemoSessionError,
  createDemoSessionToken,
  hashDemoSessionToken,
  assertActiveDemoSession,
} from "@/lib/server/demo-session";
import { findDemoSessionByToken } from "@/lib/server/demo-scenario";

export const runtime = "nodejs";

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

export async function POST(request: Request) {
  const id = requestId();
  try {
    assertSameOrigin(request);
    const cookieStore = await cookies();
    const customerToken = cookieStore.get(DEMO_SESSION_COOKIE)?.value;
    if (!customerToken) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "The demo session cookie is missing.",
        401,
      );
    }

    const customerHash = hashDemoSessionToken(customerToken);
    const client = getAmplifyServerClient();
    const current = await findDemoSessionByToken(client, customerHash, "customer");
    if (!current) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "The demo session cookie is invalid.",
        401,
      );
    }

    assertActiveDemoSession({
      sessionId: current.session.id,
      actorId: current.actorId,
      role: "customer",
      expiresAt: new Date(current.session.expires_at),
      closedAt: current.session.closed_at ? new Date(current.session.closed_at) : null,
      operationCount: current.session.operation_count,
      operationLimit: current.session.operation_limit,
    });

    const pairingToken = createDemoSessionToken();
    const pairingResponse = await client.rpc("create_demo_pairing_token", {
      p_session_id: current.session.id,
      p_customer_token_hash: customerHash,
      p_token_hash: hashDemoSessionToken(pairingToken),
    });
    if (pairingResponse.error) {
      throw pairingResponse.error;
    }

    const pairing = firstRow(pairingResponse.data as { expires_at?: string } | { expires_at?: string }[] | null);
    if (!pairing?.expires_at) {
      throw new Error("The demo pairing token was not created.");
    }

    return apiJson(
      {
        pairingToken,
        expiresAt: pairing.expires_at,
      },
      201,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
