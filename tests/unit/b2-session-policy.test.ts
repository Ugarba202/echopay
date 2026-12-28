import assert from "node:assert/strict";
import test from "node:test";
import {
  assertActiveDemoSession,
  assertActorOwnership,
  assertDemoSessionToken,
  assertOperationAvailable,
  assertRole,
  assertSameDemoSession,
  createDemoSessionToken,
  DemoSessionError,
  hashDemoSessionToken,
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
