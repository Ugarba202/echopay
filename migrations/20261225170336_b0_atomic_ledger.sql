-- EchoPay B0 core schema and atomic sandbox posting path.
--
-- This migration contains only synthetic-demo persistence. It does not model
-- bank credentials, cards, OTPs, phone numbers, or live payment providers.

CREATE TABLE public.demo_sessions (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  operation_count integer NOT NULL DEFAULT 0 CHECK (operation_count >= 0),
  operation_limit integer NOT NULL DEFAULT 50 CHECK (operation_limit > 0)
);

CREATE TABLE public.actors (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  role text NOT NULL CHECK (role IN ('customer', 'agent', 'system')),
  alias text NOT NULL CHECK (length(trim(alias)) BETWEEN 1 AND 80),
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ha')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  UNIQUE (session_id, role, alias)
);

CREATE TABLE public.accounts (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  owner_id uuid,
  kind text NOT NULL CHECK (kind IN ('customer', 'recipient', 'agent', 'fee', 'system')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  balance_minor bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  UNIQUE (session_id, owner_id, kind, currency),
  CHECK (
    (kind IN ('customer', 'recipient', 'agent', 'fee') AND owner_id IS NOT NULL AND balance_minor >= 0)
    OR (kind = 'system' AND owner_id IS NULL)
  )
);

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_owner_fk
  FOREIGN KEY (session_id, owner_id)
  REFERENCES public.actors(session_id, id);

CREATE TABLE public.recipients (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  alias text NOT NULL CHECK (length(trim(alias)) BETWEEN 1 AND 80),
  account_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  UNIQUE (session_id, alias),
  FOREIGN KEY (session_id, account_id)
    REFERENCES public.accounts(session_id, id)
);

CREATE TABLE public.intents (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  customer_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('transfer', 'cashout')),
  recipient_id uuid,
  agent_id uuid,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  fee_minor bigint NOT NULL CHECK (fee_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  quote_version integer NOT NULL DEFAULT 1 CHECK (quote_version > 0),
  quote_digest text NOT NULL CHECK (length(quote_digest) BETWEEN 32 AND 256),
  status text NOT NULL DEFAULT 'CREATED'
    CHECK (status IN (
      'CREATED', 'AWAITING_AGENT', 'REVIEW_READY', 'REJECTED_MISMATCH',
      'APPROVED', 'COMMITTED', 'EXPIRED', 'CANCELLED', 'FAILED'
    )),
  expires_at timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  FOREIGN KEY (session_id, customer_id)
    REFERENCES public.actors(session_id, id),
  FOREIGN KEY (session_id, recipient_id)
    REFERENCES public.recipients(session_id, id),
  FOREIGN KEY (session_id, agent_id)
    REFERENCES public.actors(session_id, id),
  CHECK (
    (type = 'transfer' AND recipient_id IS NOT NULL AND agent_id IS NULL)
    OR (type = 'cashout' AND recipient_id IS NULL AND agent_id IS NOT NULL)
  )
);

CREATE TABLE public.agent_requests (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  intent_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  fee_minor bigint NOT NULL CHECK (fee_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('MATCHED', 'REJECTED')),
  mismatch_reason text,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  FOREIGN KEY (session_id, intent_id)
    REFERENCES public.intents(session_id, id),
  FOREIGN KEY (session_id, agent_id)
    REFERENCES public.actors(session_id, id)
);

CREATE TABLE public.approvals (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  intent_id uuid NOT NULL,
  quote_version integer NOT NULL CHECK (quote_version > 0),
  quote_digest text NOT NULL CHECK (length(quote_digest) BETWEEN 32 AND 256),
  actor_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('web', 'voice-simulator')),
  review_challenge_hash text NOT NULL CHECK (length(review_challenge_hash) >= 32),
  authenticated_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  UNIQUE (session_id, id),
  UNIQUE (session_id, intent_id, quote_version),
  FOREIGN KEY (session_id, intent_id)
    REFERENCES public.intents(session_id, id),
  FOREIGN KEY (session_id, actor_id)
    REFERENCES public.actors(session_id, id)
);

CREATE TABLE public.ledger_transactions (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  intent_id uuid NOT NULL,
  execution_key text NOT NULL CHECK (length(trim(execution_key)) BETWEEN 16 AND 200),
  request_hash text NOT NULL CHECK (length(request_hash) BETWEEN 32 AND 256),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, id),
  UNIQUE (session_id, intent_id),
  UNIQUE (session_id, execution_key),
  FOREIGN KEY (session_id, intent_id)
    REFERENCES public.intents(session_id, id)
);

CREATE TABLE public.ledger_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  ledger_transaction_id uuid NOT NULL,
  account_id uuid NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  signed_minor bigint NOT NULL CHECK (signed_minor <> 0),
  FOREIGN KEY (session_id, ledger_transaction_id)
    REFERENCES public.ledger_transactions(session_id, id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES public.accounts(session_id, id)
);

CREATE TABLE public.idempotency_keys (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  actor_id uuid NOT NULL,
  operation text NOT NULL CHECK (length(trim(operation)) BETWEEN 1 AND 80),
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 16 AND 200),
  request_hash text NOT NULL CHECK (length(request_hash) BETWEEN 32 AND 256),
  result_ref uuid,
  status text NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMMITTED', 'FAILED')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  UNIQUE (session_id, actor_id, operation, idempotency_key),
  FOREIGN KEY (session_id, actor_id)
    REFERENCES public.actors(session_id, id)
);

CREATE TABLE public.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  actor_id uuid,
  intent_id uuid,
  action text NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 80),
  reason_code text CHECK (reason_code IS NULL OR length(reason_code) <= 120),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (session_id, actor_id)
    REFERENCES public.actors(session_id, id),
  FOREIGN KEY (session_id, intent_id)
    REFERENCES public.intents(session_id, id)
);

CREATE INDEX demo_sessions_expiry_idx
  ON public.demo_sessions (expires_at);
CREATE INDEX actors_session_role_idx
  ON public.actors (session_id, role);
CREATE INDEX accounts_session_kind_idx
  ON public.accounts (session_id, kind, currency);
CREATE UNIQUE INDEX accounts_fee_currency_idx
  ON public.accounts (session_id, currency)
  WHERE kind = 'fee';
CREATE INDEX intents_session_status_idx
  ON public.intents (session_id, status, created_at);
CREATE INDEX agent_requests_intent_idx
  ON public.agent_requests (session_id, intent_id, submitted_at DESC);
CREATE INDEX approvals_expiry_idx
  ON public.approvals (session_id, expires_at);
CREATE INDEX ledger_entries_transaction_idx
  ON public.ledger_entries (session_id, ledger_transaction_id);
CREATE INDEX audit_events_intent_idx
  ON public.audit_events (session_id, intent_id, created_at);

CREATE OR REPLACE FUNCTION public.commit_sandbox_intent(
  p_session_id uuid,
  p_customer_id uuid,
  p_intent_id uuid,
  p_execution_key text,
  p_quote_version integer,
  p_quote_digest text,
  p_approval_id uuid,
  p_idempotency_key text,
  p_request_hash text,
  p_ledger_transaction_id uuid,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  ledger_transaction_id uuid,
  intent_id uuid,
  status text,
  amount_minor bigint,
  fee_minor bigint,
  total_minor bigint,
  currency text,
  committed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_intent public.intents%ROWTYPE;
  v_session public.demo_sessions%ROWTYPE;
  v_customer_actor public.actors%ROWTYPE;
  v_approval public.approvals%ROWTYPE;
  v_existing_tx public.ledger_transactions%ROWTYPE;
  v_idempotency public.idempotency_keys%ROWTYPE;
  v_latest_request public.agent_requests%ROWTYPE;
  v_customer_account_id uuid;
  v_destination_account_id uuid;
  v_fee_account_id uuid;
  v_total_minor bigint;
  v_balance_minor bigint;
  v_entry_count integer;
  v_account record;
BEGIN
  IF p_session_id IS NULL OR p_customer_id IS NULL OR p_intent_id IS NULL
     OR p_execution_key IS NULL OR p_quote_digest IS NULL OR p_approval_id IS NULL
     OR p_idempotency_key IS NULL OR p_request_hash IS NULL
     OR p_ledger_transaction_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_commit_input';
  END IF;

  SELECT * INTO v_session
  FROM public.demo_sessions
  WHERE id = p_session_id
  FOR SHARE;

  IF NOT FOUND OR v_session.closed_at IS NOT NULL OR v_session.expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired';
  END IF;

  SELECT * INTO v_customer_actor
  FROM public.actors
  WHERE session_id = p_session_id AND id = p_customer_id
  FOR SHARE;

  IF NOT FOUND OR v_customer_actor.role <> 'customer' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'customer_role_required';
  END IF;

  -- A repeated request with the same execution key is safe to replay.
  SELECT * INTO v_existing_tx
  FROM public.ledger_transactions
  WHERE session_id = p_session_id AND execution_key = p_execution_key;

  IF FOUND THEN
    IF v_existing_tx.intent_id <> p_intent_id
       OR v_existing_tx.request_hash <> p_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'execution_key_conflict';
    END IF;

    RETURN QUERY
    SELECT lt.id, i.id, i.status, i.amount_minor, i.fee_minor,
           i.amount_minor + i.fee_minor, lt.currency, lt.committed_at
    FROM public.ledger_transactions lt
    JOIN public.intents i
      ON i.session_id = lt.session_id AND i.id = lt.intent_id
    WHERE lt.session_id = p_session_id AND lt.id = v_existing_tx.id;
    RETURN;
  END IF;

  SELECT * INTO v_idempotency
  FROM public.idempotency_keys
  WHERE session_id = p_session_id
    AND actor_id = p_customer_id
    AND operation = 'commit-sandbox-intent'
    AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotency.request_hash <> p_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'idempotency_key_conflict';
    END IF;

    IF v_idempotency.result_ref IS NOT NULL THEN
      RETURN QUERY
      SELECT lt.id, i.id, i.status, i.amount_minor, i.fee_minor,
             i.amount_minor + i.fee_minor, lt.currency, lt.committed_at
      FROM public.ledger_transactions lt
      JOIN public.intents i
        ON i.session_id = lt.session_id AND i.id = lt.intent_id
      WHERE lt.session_id = p_session_id AND lt.id = v_idempotency.result_ref;
      RETURN;
    END IF;

    IF v_idempotency.status = 'FAILED'
       OR v_idempotency.expires_at <= p_now THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'idempotency_key_expired';
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'idempotency_request_in_progress';
  ELSE
    INSERT INTO public.idempotency_keys (
      session_id, actor_id, operation, idempotency_key, request_hash,
      status, expires_at
    ) VALUES (
      p_session_id, p_customer_id, 'commit-sandbox-intent', p_idempotency_key,
      p_request_hash, 'IN_PROGRESS', p_now + interval '10 minutes'
    );
  END IF;

  SELECT * INTO v_intent
  FROM public.intents
  WHERE session_id = p_session_id AND id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_not_found';
  END IF;

  IF v_intent.customer_id <> p_customer_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'intent_customer_mismatch';
  END IF;

  IF v_intent.status <> 'REVIEW_READY' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_not_review_ready';
  END IF;

  IF v_intent.expires_at <= p_now THEN
    UPDATE public.intents
    SET status = 'EXPIRED', version = version + 1, updated_at = p_now
    WHERE session_id = p_session_id AND id = p_intent_id;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_expired';
  END IF;

  IF v_intent.quote_version <> p_quote_version
     OR v_intent.quote_digest <> p_quote_digest THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'quote_mismatch';
  END IF;

  SELECT * INTO v_approval
  FROM public.approvals
  WHERE session_id = p_session_id AND id = p_approval_id
  FOR UPDATE;

  IF NOT FOUND OR v_approval.intent_id <> p_intent_id
     OR v_approval.actor_id <> p_customer_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'approval_mismatch';
  END IF;

  IF v_approval.quote_version <> p_quote_version
     OR v_approval.quote_digest <> p_quote_digest THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'approval_quote_mismatch';
  END IF;

  IF v_approval.consumed_at IS NOT NULL OR v_approval.expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'approval_expired_or_consumed';
  END IF;

  IF v_intent.amount_minor > 9223372036854775807 - v_intent.fee_minor THEN
    RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'amount_overflow';
  END IF;
  v_total_minor := v_intent.amount_minor + v_intent.fee_minor;

  SELECT a.id INTO v_customer_account_id
  FROM public.accounts a
  WHERE a.session_id = p_session_id
    AND a.owner_id = p_customer_id
    AND a.kind = 'customer'
    AND a.currency = v_intent.currency;

  IF v_customer_account_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'customer_account_not_found';
  END IF;

  IF v_intent.type = 'transfer' THEN
    SELECT r.account_id INTO v_destination_account_id
    FROM public.recipients r
    JOIN public.accounts destination
      ON destination.session_id = r.session_id
     AND destination.id = r.account_id
     AND destination.kind = 'recipient'
    WHERE r.session_id = p_session_id AND r.id = v_intent.recipient_id;
  ELSE
    SELECT ar.* INTO v_latest_request
    FROM public.agent_requests ar
    WHERE ar.session_id = p_session_id
      AND ar.intent_id = p_intent_id
    ORDER BY ar.submitted_at DESC, ar.id DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND OR v_latest_request.status <> 'MATCHED'
       OR v_latest_request.agent_id <> v_intent.agent_id
       OR v_latest_request.amount_minor <> v_intent.amount_minor
       OR v_latest_request.fee_minor <> v_intent.fee_minor
       OR v_latest_request.currency <> v_intent.currency THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'agent_request_mismatch';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.actors agent
      WHERE agent.session_id = p_session_id
        AND agent.id = v_intent.agent_id
        AND agent.role = 'agent'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'agent_role_required';
    END IF;

    SELECT a.id INTO v_destination_account_id
    FROM public.accounts a
    WHERE a.session_id = p_session_id
      AND a.owner_id = v_intent.agent_id
      AND a.kind = 'agent'
      AND a.currency = v_intent.currency;
  END IF;

  SELECT a.id INTO v_fee_account_id
  FROM public.accounts a
  WHERE a.session_id = p_session_id
    AND a.kind = 'fee'
    AND a.currency = v_intent.currency;

  IF v_destination_account_id IS NULL OR v_fee_account_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'posting_account_not_found';
  END IF;

  IF v_destination_account_id = v_customer_account_id
     OR v_fee_account_id = v_customer_account_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invalid_posting_accounts';
  END IF;

  -- Lock every affected account in UUID order to avoid lock-order deadlocks.
  FOR v_account IN
    SELECT a.id, a.balance_minor, a.currency
    FROM public.accounts a
    WHERE a.session_id = p_session_id
      AND a.id IN (v_customer_account_id, v_destination_account_id, v_fee_account_id)
    ORDER BY a.id
    FOR UPDATE
  LOOP
    IF v_account.currency <> v_intent.currency THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'currency_mismatch';
    END IF;

    IF v_account.id = v_customer_account_id THEN
      v_balance_minor := v_account.balance_minor;
      IF v_balance_minor < v_total_minor THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'insufficient_balance';
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.ledger_transactions (
    id, session_id, intent_id, execution_key, request_hash, currency
  ) VALUES (
    p_ledger_transaction_id, p_session_id, p_intent_id, p_execution_key,
    p_request_hash, v_intent.currency
  );

  INSERT INTO public.ledger_entries (
    session_id, ledger_transaction_id, account_id, currency, signed_minor
  ) VALUES
    (p_session_id, p_ledger_transaction_id, v_customer_account_id,
     v_intent.currency, -v_total_minor),
    (p_session_id, p_ledger_transaction_id, v_destination_account_id,
     v_intent.currency, v_intent.amount_minor);

  IF v_intent.fee_minor > 0 THEN
    INSERT INTO public.ledger_entries (
      session_id, ledger_transaction_id, account_id, currency, signed_minor
    ) VALUES (
      p_session_id, p_ledger_transaction_id, v_fee_account_id,
      v_intent.currency, v_intent.fee_minor
    );
  END IF;

  SELECT count(*), COALESCE(sum(le.signed_minor), 0)
  INTO v_entry_count, v_balance_minor
  FROM public.ledger_entries le
  WHERE le.session_id = p_session_id
    AND le.ledger_transaction_id = p_ledger_transaction_id;

  IF v_entry_count < 2 OR v_balance_minor <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'unbalanced_ledger';
  END IF;

  UPDATE public.accounts
  SET balance_minor = balance_minor - v_total_minor
  WHERE session_id = p_session_id AND id = v_customer_account_id;

  UPDATE public.accounts
  SET balance_minor = balance_minor + v_intent.amount_minor
  WHERE session_id = p_session_id AND id = v_destination_account_id;

  IF v_intent.fee_minor > 0 THEN
    UPDATE public.accounts
    SET balance_minor = balance_minor + v_intent.fee_minor
    WHERE session_id = p_session_id AND id = v_fee_account_id;
  END IF;

  UPDATE public.approvals
  SET consumed_at = p_now
  WHERE session_id = p_session_id AND id = p_approval_id;

  UPDATE public.intents
  SET status = 'COMMITTED', version = version + 1, updated_at = p_now
  WHERE session_id = p_session_id AND id = p_intent_id;

  UPDATE public.idempotency_keys
  SET status = 'COMMITTED', result_ref = p_ledger_transaction_id
  WHERE session_id = p_session_id
    AND actor_id = p_customer_id
    AND operation = 'commit-sandbox-intent'
    AND idempotency_key = p_idempotency_key;

  INSERT INTO public.audit_events (
    session_id, actor_id, intent_id, action, reason_code, metadata
  ) VALUES (
    p_session_id, p_customer_id, p_intent_id, 'SANDBOX_COMMITTED', NULL,
    jsonb_build_object(
      'ledgerTransactionId', p_ledger_transaction_id,
      'amountMinor', v_intent.amount_minor,
      'feeMinor', v_intent.fee_minor,
      'currency', v_intent.currency
    )
  );

  RETURN QUERY
  SELECT p_ledger_transaction_id, p_intent_id, 'COMMITTED'::text,
         v_intent.amount_minor, v_intent.fee_minor, v_total_minor,
         v_intent.currency, p_now;
END;
$function$;

-- Client roles receive no direct table or function access in B0. The Next.js
-- server will call the function through a server-only connection/adapter.
REVOKE ALL ON FUNCTION public.commit_sandbox_intent(
  uuid, uuid, uuid, text, integer, text, uuid, text, text, uuid, timestamptz
) FROM PUBLIC;

ALTER TABLE public.demo_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

DO $security$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name
      );
      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.commit_sandbox_intent(uuid, uuid, uuid, text, integer, text, uuid, text, text, uuid, timestamptz) FROM %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$security$;
