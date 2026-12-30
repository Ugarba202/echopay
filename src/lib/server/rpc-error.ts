import { DomainError } from "../domain/money.ts";
import { DemoSessionError } from "./demo-session.ts";

type RpcErrorLike = {
  message?: unknown;
  details?: unknown;
  code?: unknown;
};

const RPC_ERROR_MAP: Record<string, () => DomainError | DemoSessionError> = {
  demo_session_expired: () =>
    new DemoSessionError(
      "demo_session_expired_or_closed",
      "This demo session has expired or was closed. Start a new session.",
      401,
    ),
  demo_session_expired_or_closed: () =>
    new DemoSessionError(
      "demo_session_expired_or_closed",
      "This demo session has expired or was closed. Start a new session.",
      401,
    ),
  demo_operation_limit_reached: () =>
    new DemoSessionError(
      "demo_operation_limit_reached",
      "This demo session has reached its operation limit. Start a new session.",
      429,
    ),
  customer_role_required: () =>
    new DemoSessionError(
      "demo_role_not_allowed",
      "This action requires the customer role.",
      403,
    ),
  intent_customer_mismatch: () =>
    new DemoSessionError(
      "demo_actor_mismatch",
      "This intent does not belong to the active customer.",
      403,
    ),
  demo_actor_role_mismatch: () =>
    new DemoSessionError(
      "demo_actor_mismatch",
      "This actor is not assigned to the current demo session.",
      403,
    ),
  recipient_not_found: () =>
    new DomainError("invalid_intent_input", "The selected recipient was not found in this session.", 404),
  agent_not_found: () =>
    new DomainError("invalid_intent_input", "The selected agent was not found in this session.", 404),
  intent_not_found: () =>
    new DomainError("intent_not_found", "The requested transaction intent was not found.", 404),
  intent_expired: () =>
    new DomainError("intent_expired", "This quote has expired. Start a new transaction.", 409),
  intent_not_review_ready: () =>
    new DomainError("intent_not_review_ready", "This transaction is not ready for approval.", 409),
  intent_already_terminal: () =>
    new DomainError("invalid_state_transition", "This transaction is already finalized and cannot be changed.", 409),
  quote_mismatch: () =>
    new DomainError("quote_mismatch", "The submitted quote does not match the server quote. Review again.", 409),
  approval_quote_mismatch: () =>
    new DomainError("quote_mismatch", "The approval does not match the current quote. Review again.", 409),
  approval_expired_or_consumed: () =>
    new DomainError("approval_expired_or_consumed", "This review confirmation was already used or has expired.", 409),
  approval_mismatch: () =>
    new DomainError("invalid_review_challenge", "The review confirmation does not match this transaction.", 403),
  agent_request_mismatch: () =>
    new DomainError("quote_mismatch", "The agent request does not match the customer's intent.", 409),
  idempotency_key_conflict: () =>
    new DomainError("idempotency_key_conflict", "This idempotency key was already used with different transaction details.", 409),
  execution_key_conflict: () =>
    new DomainError("execution_key_conflict", "This execution key was already used for a different transaction.", 409),
  idempotency_request_in_progress: () =>
    new DomainError("idempotency_key_conflict", "This approval request is already being processed.", 409, true),
  insufficient_balance: () =>
    new DomainError("insufficient_balance", "Insufficient sandbox balance for this amount and fee.", 400),
  amount_overflow: () =>
    new DomainError("amount_overflow", "Amount exceeds the supported integer range.", 400),
  invalid_intent_input: () =>
    new DomainError("invalid_intent_input", "The transaction request details are invalid.", 400),
  invalid_review_challenge: () =>
    new DomainError("invalid_review_challenge", "The review confirmation token is invalid.", 400),
};

export function extractRpcErrorMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const candidate = error as RpcErrorLike;
  if (typeof candidate.message === "string" && candidate.message.trim().length > 0) {
    return candidate.message.trim();
  }
  return null;
}

export function mapRpcError(error: unknown): DomainError | DemoSessionError | null {
  const message = extractRpcErrorMessage(error);
  if (!message) {
    return null;
  }

  const exact = RPC_ERROR_MAP[message];
  if (exact) {
    return exact();
  }

  for (const [key, factory] of Object.entries(RPC_ERROR_MAP)) {
    if (message.includes(key)) {
      return factory();
    }
  }

  return null;
}
