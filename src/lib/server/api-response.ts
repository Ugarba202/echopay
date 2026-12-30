import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { DomainError } from "@/lib/domain/money";
import { AmplifyServerConfigurationError } from "@/lib/server/amplify-client";
import { assertSameOriginHeaders, DemoSessionError } from "@/lib/server/demo-session";
import { mapRpcError } from "@/lib/server/rpc-error";

export type ApiRequestId = string;

export function requestId(): ApiRequestId {
  return randomUUID();
}

export function apiJson<T>(data: T, status = 200, id = requestId()) {
  return NextResponse.json(
    { data, requestId: id },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

/**
 * Cookie-mutating browser requests must stay on the EchoPay origin.
 * In production, requests without a matching Origin (or Sec-Fetch-Site:
 * same-origin) are rejected; in local development, CLI smoke tests without an
 * Origin header remain permitted.
 */
export function assertSameOrigin(request: Request): void {
  assertSameOriginHeaders({
    requestUrl: request.url,
    origin: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    requireOrigin: process.env.NODE_ENV === "production",
  });
}

export function apiError(error: unknown, id = requestId()) {
  if (error instanceof DemoSessionError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, retryable: false }, requestId: id },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (error instanceof DomainError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, retryable: error.retryable }, requestId: id },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const mappedRpc = mapRpcError(error);
  if (mappedRpc) {
    const retryable = mappedRpc instanceof DomainError ? mappedRpc.retryable : false;
    return NextResponse.json(
      { error: { code: mappedRpc.code, message: mappedRpc.message, retryable }, requestId: id },
      { status: mappedRpc.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (error instanceof AmplifyServerConfigurationError) {
    return NextResponse.json(
      { error: { code: "server_not_configured", message: error.message, retryable: true }, requestId: id },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (process.env.NODE_ENV !== "production") {
    console.error("[EchoPay API error]", {
      requestId: id,
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : JSON.stringify(error),
    });
  }

  return NextResponse.json(
    { error: { code: "demo_session_unavailable", message: "The demo session is temporarily unavailable.", retryable: true }, requestId: id },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
