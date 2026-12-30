import { cookies } from "next/headers";
import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { apiError, apiJson, requestId } from "@/lib/server/api-response";
import { DEMO_AGENT_COOKIE, DEMO_SESSION_COOKIE, DemoSessionError, hashDemoSessionToken, assertActiveDemoSession } from "@/lib/server/demo-session";
import { findDemoSessionByToken } from "@/lib/server/demo-scenario";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const id = requestId();
  try {
    const role = new URL(request.url).searchParams.get("role") === "agent" ? "agent" : "customer";
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(role === "agent" ? DEMO_AGENT_COOKIE : DEMO_SESSION_COOKIE)?.value;
    const tokenHash = rawToken ? hashDemoSessionToken(rawToken) : null;

    if (!tokenHash) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "The demo session cookie is missing.",
        401,
      );
    }

    const found = await findDemoSessionByToken(getAmplifyServerClient(), tokenHash, role);
    if (!found) {
      throw new DemoSessionError(
        "invalid_demo_token",
        "The demo session cookie is invalid.",
        401,
      );
    }

    const contextResponse = await getAmplifyServerClient().rpc("assert_demo_context", {
      p_session_id: found.session.id,
      p_actor_id: found.actorId,
      p_role: role,
    });
    if (contextResponse.error) {
      throw new DemoSessionError(
        "demo_actor_mismatch",
        "This demo role is not assigned to the current session.",
        403,
      );
    }

    assertActiveDemoSession({
      sessionId: found.session.id,
      actorId: found.actorId,
      role,
      expiresAt: new Date(found.session.expires_at),
      closedAt: found.session.closed_at ? new Date(found.session.closed_at) : null,
      operationCount: found.session.operation_count,
      operationLimit: found.session.operation_limit,
    });

    return apiJson(
      {
        sessionId: found.session.id,
        actorId: found.actorId,
        role,
        expiresAt: found.session.expires_at,
        operationCount: found.session.operation_count,
        operationLimit: found.session.operation_limit,
      },
      200,
      id,
    );
  } catch (error) {
    return apiError(error, id);
  }
}
