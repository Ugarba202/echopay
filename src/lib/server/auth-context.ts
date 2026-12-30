import { cookies } from "next/headers";
import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { findDemoSessionByToken } from "@/lib/server/demo-scenario";
import {
  assertActiveDemoSession,
  DEMO_AGENT_COOKIE,
  DEMO_SESSION_COOKIE,
  DemoSessionError,
  hashDemoSessionToken,
  type DemoPrincipal,
  type DemoRole,
} from "@/lib/server/demo-session";

export type AuthenticatedDemoContext = {
  client: ReturnType<typeof getAmplifyServerClient>;
  principal: DemoPrincipal;
};

/**
 * Resolves and authenticates the server-side demo principal from the role's
 * HttpOnly cookie. Never trusts client headers or role toggles.
 */
export async function requireDemoPrincipal(
  role: DemoRole,
): Promise<AuthenticatedDemoContext> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(
    role === "agent" ? DEMO_AGENT_COOKIE : DEMO_SESSION_COOKIE,
  )?.value;

  if (!rawToken) {
    throw new DemoSessionError(
      "invalid_demo_token",
      "The demo session cookie is missing.",
      401,
    );
  }

  const tokenHash = hashDemoSessionToken(rawToken);
  const client = getAmplifyServerClient();
  const found = await findDemoSessionByToken(client, tokenHash, role);

  if (!found) {
    throw new DemoSessionError(
      "invalid_demo_token",
      "The demo session cookie is invalid.",
      401,
    );
  }

  const principal: DemoPrincipal = {
    sessionId: found.session.id,
    actorId: found.actorId,
    role,
    expiresAt: new Date(found.session.expires_at),
    closedAt: found.session.closed_at ? new Date(found.session.closed_at) : null,
    operationCount: found.session.operation_count,
    operationLimit: found.session.operation_limit,
  };

  assertActiveDemoSession(principal);

  const contextResponse = await client.rpc("assert_demo_context", {
    p_session_id: principal.sessionId,
    p_actor_id: principal.actorId,
    p_role: role,
  });

  if (contextResponse.error) {
    throw new DemoSessionError(
      "demo_actor_mismatch",
      "This demo role is not assigned to the current session.",
      403,
    );
  }

  return { client, principal };
}
