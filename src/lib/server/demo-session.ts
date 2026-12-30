import { createHash, randomBytes } from "node:crypto";

export const DEMO_SESSION_COOKIE = "echopay_demo_session";
export const DEMO_AGENT_COOKIE = "echopay_demo_agent";
export const DEMO_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;
const DEMO_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type DemoRole = "customer" | "agent";

export type DemoPrincipal = {
  sessionId: string;
  actorId: string;
  role: DemoRole;
  expiresAt: Date;
  closedAt: Date | null;
  operationCount: number;
  operationLimit: number;
};

export type DemoSessionErrorCode =
  | "invalid_demo_token"
  | "demo_session_expired_or_closed"
  | "demo_session_mismatch"
  | "demo_actor_mismatch"
  | "demo_role_not_allowed"
  | "invalid_request_origin"
  | "demo_operation_limit_reached";

export class DemoSessionError extends Error {
  readonly code: DemoSessionErrorCode;
  readonly status: number;

  constructor(code: DemoSessionErrorCode, message: string, status = 403) {
    super(message);
    this.name = "DemoSessionError";
    this.code = code;
    this.status = status;
  }
}

export function createDemoSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function assertDemoSessionToken(value: unknown): string {
  if (typeof value !== "string" || !DEMO_TOKEN_PATTERN.test(value)) {
    throw new DemoSessionError(
      "invalid_demo_token",
      "The demo session token is missing or invalid.",
      401,
    );
  }

  return value;
}

export function hashDemoSessionToken(value: unknown): string {
  const token = assertDemoSessionToken(value);
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function assertActiveDemoSession(
  principal: DemoPrincipal,
  now = new Date(),
): void {
  if (principal.closedAt !== null || principal.expiresAt.getTime() <= now.getTime()) {
    throw new DemoSessionError(
      "demo_session_expired_or_closed",
      "This demo session has expired or was closed. Start a new session.",
      401,
    );
  }
}

export function assertSameDemoSession(
  principal: DemoPrincipal,
  sessionId: string,
): void {
  if (principal.sessionId !== sessionId) {
    throw new DemoSessionError(
      "demo_session_mismatch",
      "The requested record is outside this demo session.",
      403,
    );
  }
}

export function assertActorOwnership(
  principal: DemoPrincipal,
  actorId: string,
): void {
  if (principal.actorId !== actorId) {
    throw new DemoSessionError(
      "demo_actor_mismatch",
      "This actor is not assigned to the current demo session.",
      403,
    );
  }
}

export function assertRole(
  principal: DemoPrincipal,
  expectedRole: DemoRole,
): void {
  if (principal.role !== expectedRole) {
    throw new DemoSessionError(
      "demo_role_not_allowed",
      `This action requires the ${expectedRole} role.`,
      403,
    );
  }
}

export function assertOperationAvailable(principal: DemoPrincipal): void {
  if (principal.operationCount >= principal.operationLimit) {
    throw new DemoSessionError(
      "demo_operation_limit_reached",
      "This demo session has reached its operation limit. Start a new session.",
      429,
    );
  }
}

/**
 * Combines parent session bounds with an actor-specific token's bounds so an
 * individually revoked or earlier-expiring role token cannot outlive its grant.
 */
export function resolveEffectiveTokenBounds(
  sessionExpiresAt: string,
  sessionClosedAt: string | null,
  tokenExpiresAt: string,
  tokenClosedAt: string | null,
): { expires_at: string; closed_at: string | null } {
  const effectiveExpiresAt =
    new Date(tokenExpiresAt).getTime() < new Date(sessionExpiresAt).getTime()
      ? tokenExpiresAt
      : sessionExpiresAt;

  let effectiveClosedAt: string | null = sessionClosedAt;
  if (tokenClosedAt !== null) {
    effectiveClosedAt =
      sessionClosedAt === null ||
      new Date(tokenClosedAt).getTime() < new Date(sessionClosedAt).getTime()
        ? tokenClosedAt
        : sessionClosedAt;
  }

  return {
    expires_at: effectiveExpiresAt,
    closed_at: effectiveClosedAt,
  };
}

export function assertSameOriginHeaders(input: {
  requestUrl: string;
  origin: string | null;
  secFetchSite: string | null;
  requireOrigin: boolean;
}): void {
  const { requestUrl, origin, secFetchSite, requireOrigin } = input;
  const expectedOrigin = new URL(requestUrl).origin;

  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new DemoSessionError(
      "invalid_request_origin",
      "This request must come from the EchoPay application.",
      403,
    );
  }

  if (origin) {
    if (origin !== expectedOrigin) {
      throw new DemoSessionError(
        "invalid_request_origin",
        "This request must come from the EchoPay application.",
        403,
      );
    }
    return;
  }

  if (requireOrigin && secFetchSite !== "same-origin") {
    throw new DemoSessionError(
      "invalid_request_origin",
      "This request must include a valid EchoPay origin.",
      403,
    );
  }
}
