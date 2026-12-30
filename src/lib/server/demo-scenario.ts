import {
  createDemoSessionToken,
  DEMO_AGENT_COOKIE,
  DEMO_SESSION_COOKIE,
  hashDemoSessionToken,
  resolveEffectiveTokenBounds,
  type DemoRole,
} from "@/lib/server/demo-session";
import type { getAmplifyServerClient } from "@/lib/server/amplify-client";

type AmplifyServerClient = ReturnType<typeof getAmplifyServerClient>;

export type DemoScenario = {
  sessionId: string;
  customerId: string;
  agentId: string;
  customerToken: string;
  agentToken: string;
  expiresAt: string;
};

export type DemoSessionRow = {
  id: string;
  expires_at: string;
  closed_at: string | null;
  operation_count: number;
  operation_limit: number;
};

type SeedRow = {
  session_id: string;
  expires_at: string;
  customer_id: string;
  agent_id: string;
};

function firstRow<T>(data: T | T[] | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

export async function createDemoScenario(
  client: AmplifyServerClient,
  locale: "en" | "ha",
): Promise<DemoScenario> {
  const customerToken = createDemoSessionToken();
  const agentToken = createDemoSessionToken();
  const customerHash = hashDemoSessionToken(customerToken);
  const agentHash = hashDemoSessionToken(agentToken);

  const seedResponse = await client.rpc("create_demo_session", {
    p_token_hash: customerHash,
    p_locale: locale,
  });
  if (seedResponse.error) {
    throw seedResponse.error;
  }

  const seed = firstRow(seedResponse.data as SeedRow | SeedRow[] | null);
  if (!seed) {
    throw new Error("The demo session seed returned no session.");
  }

  const agentResponse = await client.rpc("issue_demo_actor_token", {
    p_session_id: seed.session_id,
    p_actor_id: seed.agent_id,
    p_token_hash: agentHash,
  });
  if (agentResponse.error) {
    await client.rpc("close_demo_session", {
      p_session_id: seed.session_id,
      p_token_hash: customerHash,
    });
    throw agentResponse.error;
  }

  return {
    sessionId: seed.session_id,
    customerId: seed.customer_id,
    agentId: seed.agent_id,
    customerToken,
    agentToken,
    expiresAt: seed.expires_at,
  };
}

export async function findDemoSessionByToken(
  client: AmplifyServerClient,
  tokenHash: string,
  role: DemoRole,
): Promise<{ session: DemoSessionRow; actorId: string } | null> {
  if (role === "customer") {
    const sessionResponse = await client
      .from("demo_sessions")
      .select("id, expires_at, closed_at, operation_count, operation_limit")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (sessionResponse.error) {
      throw sessionResponse.error;
    }
    if (!sessionResponse.data) {
      return null;
    }

    const actorResponse = await client
      .from("actors")
      .select("id")
      .eq("session_id", sessionResponse.data.id)
      .eq("role", "customer")
      .maybeSingle();
    if (actorResponse.error) {
      throw actorResponse.error;
    }
    if (!actorResponse.data) {
      return null;
    }

    return {
      session: sessionResponse.data as DemoSessionRow,
      actorId: actorResponse.data.id as string,
    };
  }

  const tokenResponse = await client
    .from("demo_actor_tokens")
    .select("session_id, actor_id, expires_at, closed_at")
    .eq("token_hash", tokenHash)
    .eq("role", role)
    .maybeSingle();
  if (tokenResponse.error) {
    throw tokenResponse.error;
  }
  if (!tokenResponse.data) {
    return null;
  }

  const sessionResponse = await client
    .from("demo_sessions")
    .select("id, expires_at, closed_at, operation_count, operation_limit")
    .eq("id", tokenResponse.data.session_id)
    .maybeSingle();
  if (sessionResponse.error) {
    throw sessionResponse.error;
  }
  if (!sessionResponse.data) {
    return null;
  }

  const session = sessionResponse.data as DemoSessionRow;
  const effectiveBounds = resolveEffectiveTokenBounds(
    session.expires_at,
    session.closed_at,
    tokenResponse.data.expires_at as string,
    (tokenResponse.data.closed_at as string | null) ?? null,
  );

  return {
    session: {
      ...session,
      expires_at: effectiveBounds.expires_at,
      closed_at: effectiveBounds.closed_at,
    },
    actorId: tokenResponse.data.actor_id as string,
  };
}

export function cookieNames() {
  return { customer: DEMO_SESSION_COOKIE, agent: DEMO_AGENT_COOKIE } as const;
}
