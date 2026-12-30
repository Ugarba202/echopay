import assert from "node:assert/strict";
import test from "node:test";
import {
  assertActiveDemoSession,
  assertActorOwnership,
  assertDemoSessionToken,
  assertOperationAvailable,
  assertRole,
  assertSameDemoSession,
  assertSameOriginHeaders,
  createDemoSessionToken,
  DemoSessionError,
  hashDemoSessionToken,
  resolveEffectiveTokenBounds,
  type DemoPrincipal,
} from "../../src/lib/server/demo-session.ts";

const activePrincipal: DemoPrincipal = {
  sessionId: "session-a",
  actorId: "customer-a",
  role: "customer",
  expiresAt: new Date("2099-01-02T00:00:00.000Z"),
  closedAt: null,
  operationCount: 0,
  operationLimit: 50,
};

test("creates and hashes a server-only session token", () => {
  const token = createDemoSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(hashDemoSessionToken(token).length, 64);
  assert.equal(hashDemoSessionToken(token), hashDemoSessionToken(token));
  assert.notEqual(hashDemoSessionToken(token), token);
});

test("rejects malformed or missing session tokens", () => {
  assert.throws(() => assertDemoSessionToken("not-a-session"), (error: unknown) => {
    return error instanceof DemoSessionError && error.code === "invalid_demo_token" && error.status === 401;
  });
});

test("accepts an active principal and rejects expiry or closure", () => {
  assert.doesNotThrow(() => assertActiveDemoSession(activePrincipal, new Date("2099-01-01T00:00:00.000Z")));
  assert.throws(
    () => assertActiveDemoSession({ ...activePrincipal, expiresAt: new Date("2025-01-01") }),
    (error: unknown) => error instanceof DemoSessionError && error.code === "demo_session_expired_or_closed",
  );
  assert.throws(
    () => assertActiveDemoSession({ ...activePrincipal, closedAt: new Date("2099-01-01") }),
    (error: unknown) => error instanceof DemoSessionError && error.code === "demo_session_expired_or_closed",
  );
});

test("keeps session, actor, and role boundaries explicit", () => {
  assert.doesNotThrow(() => assertSameDemoSession(activePrincipal, "session-a"));
  assert.throws(() => assertSameDemoSession(activePrincipal, "session-b"), /outside this demo session/);
  assert.doesNotThrow(() => assertActorOwnership(activePrincipal, "customer-a"));
  assert.throws(() => assertActorOwnership(activePrincipal, "agent-a"), /not assigned/);
  assert.doesNotThrow(() => assertRole(activePrincipal, "customer"));
  assert.throws(() => assertRole(activePrincipal, "agent"), /requires the agent role/);
});

test("enforces the per-session operation limit", () => {
  assert.doesNotThrow(() => assertOperationAvailable(activePrincipal));
  assert.throws(
    () => assertOperationAvailable({ ...activePrincipal, operationCount: 50 }),
    (error: unknown) => error instanceof DemoSessionError && error.code === "demo_operation_limit_reached" && error.status === 429,
  );
});

test("enforces actor-token revocation and earlier expiry alongside session bounds", () => {
  const revoked = resolveEffectiveTokenBounds(
    "2099-01-02T00:00:00.000Z",
    null,
    "2099-01-02T00:00:00.000Z",
    "2099-01-01T12:00:00.000Z",
  );
  assert.equal(revoked.closed_at, "2099-01-01T12:00:00.000Z");

  const earlierExpiry = resolveEffectiveTokenBounds(
    "2099-01-02T00:00:00.000Z",
    null,
    "2099-01-01T06:00:00.000Z",
    null,
  );
  assert.equal(earlierExpiry.expires_at, "2099-01-01T06:00:00.000Z");
  assert.throws(
    () =>
      assertActiveDemoSession(
        {
          ...activePrincipal,
          role: "agent",
          expiresAt: new Date(earlierExpiry.expires_at),
          closedAt: earlierExpiry.closed_at ? new Date(earlierExpiry.closed_at) : null,
        },
        new Date("2099-01-01T07:00:00.000Z"),
      ),
    (error: unknown) => error instanceof DemoSessionError && error.code === "demo_session_expired_or_closed" && error.status === 401,
  );
});

test("enforces same-origin and Sec-Fetch-Site rules on cookie-mutating routes", () => {
  assert.doesNotThrow(() =>
    assertSameOriginHeaders({
      requestUrl: "https://echopay.example/api/v1/demo/sessions",
      origin: "https://echopay.example",
      secFetchSite: "same-origin",
      requireOrigin: true,
    }),
  );

  assert.throws(
    () =>
      assertSameOriginHeaders({
        requestUrl: "https://echopay.example/api/v1/demo/sessions",
        origin: "https://evil.example",
        secFetchSite: "cross-site",
        requireOrigin: true,
      }),
    (error: unknown) => error instanceof DemoSessionError && error.code === "invalid_request_origin" && error.status === 403,
  );

  assert.throws(
    () =>
      assertSameOriginHeaders({
        requestUrl: "https://echopay.example/api/v1/demo/sessions",
        origin: null,
        secFetchSite: null,
        requireOrigin: true,
      }),
    (error: unknown) => error instanceof DemoSessionError && error.code === "invalid_request_origin" && error.status === 403,
  );

  assert.doesNotThrow(() =>
    assertSameOriginHeaders({
      requestUrl: "http://localhost:3000/api/v1/demo/sessions",
      origin: null,
      secFetchSite: null,
      requireOrigin: false,
    }),
  );
});
