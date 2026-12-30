import { getAmplifyServerClient } from "@/lib/server/amplify-client";
import { apiError, apiJson, assertSameOrigin, requestId } from "@/lib/server/api-response";
import { DEMO_AGENT_COOKIE, DEMO_SESSION_COOKIE, DEMO_SESSION_MAX_AGE_SECONDS } from "@/lib/server/demo-session";
import { createDemoScenario } from "@/lib/server/demo-scenario";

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
    const scenario = await createDemoScenario(getAmplifyServerClient(), locale);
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
