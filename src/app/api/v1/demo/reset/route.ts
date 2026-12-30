import { cookies } from "next/headers";
import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import {
  assertActiveDemoSession,
  DEMO_AGENT_COOKIE,
  DEMO_SESSION_COOKIE,
  DEMO_SESSION_MAX_AGE_SECONDS,
  DemoSessionError,
  hashDemoSessionToken,
} from "@/lib/server/demo-session";
import { createDemoScenario, findDemoSessionByToken } from "@/lib/server/demo-scenario";

export const runtime = "nodejs";

function isLocale(value: unknown): value is "en" | "ha" {
  return value === "en" || value === "ha";
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge,
    path: "/",
  };
}

export async function POST(request: Request) {
  const id = requestId();
  try {
    assertSameOrigin(request);
    const body = await request.json().catch(() => ({}));
    const locale = isLocale(body?.locale) ? body.locale : "en";
    const cookieStore = await cookies();
    const customerToken = cookieStore.get(DEMO_SESSION_COOKIE)?.value;
    if (!customerToken) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "The demo session cookie is missing.",
        401,
      );
    }

    const client = getAmplifyServerClient();
    const customerHash = hashDemoSessionToken(customerToken);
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

    const closeResponse = await client.rpc("close_demo_session", {
      p_session_id: current.session.id,
      p_token_hash: customerHash,
    });
    if (closeResponse.error) {
      throw closeResponse.error;
    }

    const scenario = await createDemoScenario(client, locale);
    const response = apiJson(
      {
        sessionId: scenario.sessionId,
        customerId: scenario.customerId,
        agentId: scenario.agentId,
        expiresAt: scenario.expiresAt,
      },
      201,
      id,
    );
    response.cookies.set(DEMO_SESSION_COOKIE, scenario.customerToken, cookieOptions(DEMO_SESSION_MAX_AGE_SECONDS));
    response.cookies.set(DEMO_AGENT_COOKIE, "", cookieOptions(0));
    return response;
  } catch (error) {
    return apiError(error, id);
  }
}
