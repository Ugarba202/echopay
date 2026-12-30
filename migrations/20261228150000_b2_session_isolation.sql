-- EchoPay B2 session, seed, and role-isolation layer.
--
-- This migration is synthetic-demo only. Session tokens are stored as hashes;
-- the raw token remains a server-side cookie concern and is never returned by
-- the database. Client roles remain without direct table or function grants.

CREATE OR REPLACE FUNCTION public.current_demo_session_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT nullif(current_setting('echopay.session_id', true), '')::uuid;
$function$;

CREATE OR REPLACE FUNCTION public.current_demo_actor_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT nullif(current_setting('echopay.actor_id', true), '')::uuid;
$function$;

CREATE OR REPLACE FUNCTION public.current_demo_role()
RETURNS text
LANGUAGE sql
STABLE
AS $function$
  SELECT nullif(current_setting('echopay.role', true), '');
$function$;

CREATE OR REPLACE FUNCTION public.assert_demo_context(
  p_session_id uuid,
  p_actor_id uuid,
  p_role text,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
BEGIN
  IF p_role NOT IN ('customer', 'agent') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'demo_role_not_allowed';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.demo_sessions
    WHERE id = p_session_id
      AND closed_at IS NULL
      AND expires_at > p_now
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired_or_closed';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.actors
    WHERE session_id = p_session_id
      AND id = p_actor_id
      AND role = p_role
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'demo_actor_role_mismatch';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_demo_session(
  p_token_hash text,
  p_locale text DEFAULT 'en',
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  session_id uuid,
  expires_at timestamptz,
  customer_id uuid,
  agent_id uuid,
  system_actor_id uuid,
  recipient_id uuid,
  customer_account_id uuid,
  agent_account_id uuid,
  recipient_account_id uuid,
  fee_account_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_session_id uuid := gen_random_uuid();
  v_customer_id uuid := gen_random_uuid();
  v_agent_id uuid := gen_random_uuid();
  v_system_actor_id uuid := gen_random_uuid();
  v_recipient_id uuid := gen_random_uuid();
  v_customer_account_id uuid := gen_random_uuid();
  v_agent_account_id uuid := gen_random_uuid();
  v_recipient_account_id uuid := gen_random_uuid();
  v_fee_account_id uuid := gen_random_uuid();
  v_expires_at timestamptz := p_now + interval '24 hours';
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64
     OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_demo_token_hash';
  END IF;

  IF p_locale NOT IN ('en', 'ha') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unsupported_demo_locale';
  END IF;

  INSERT INTO public.demo_sessions (id, token_hash, expires_at)
  VALUES (v_session_id, p_token_hash, v_expires_at);

  INSERT INTO public.actors (id, session_id, role, alias, locale)
  VALUES
    (v_customer_id, v_session_id, 'customer', 'Amina Demo', p_locale),
    (v_agent_id, v_session_id, 'agent', 'Abba Demo', p_locale),
    (v_system_actor_id, v_session_id, 'system', 'EchoPay System', p_locale);

  INSERT INTO public.accounts (
    id, session_id, owner_id, kind, currency, balance_minor
  ) VALUES
    (v_customer_account_id, v_session_id, v_customer_id, 'customer', 'NGN', 4550000),
    (v_agent_account_id, v_session_id, v_agent_id, 'agent', 'NGN', 0),
    (v_recipient_account_id, v_session_id, v_system_actor_id, 'recipient', 'NGN', 0),
    (v_fee_account_id, v_session_id, v_system_actor_id, 'fee', 'NGN', 0);

  INSERT INTO public.recipients (id, session_id, alias, account_id)
  VALUES (v_recipient_id, v_session_id, 'Musa Bello', v_recipient_account_id);

  INSERT INTO public.audit_events (
    session_id, actor_id, action, metadata
  ) VALUES (
    v_session_id,
    v_system_actor_id,
    'DEMO_SESSION_CREATED',
    jsonb_build_object('seedVersion', 1, 'locale', p_locale)
  );

  RETURN QUERY
  SELECT v_session_id, v_expires_at, v_customer_id, v_agent_id,
         v_system_actor_id, v_recipient_id, v_customer_account_id,
         v_agent_account_id, v_recipient_account_id, v_fee_account_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.close_demo_session(
  p_session_id uuid,
  p_token_hash text,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_closed boolean;
BEGIN
  UPDATE public.demo_sessions
  SET closed_at = p_now
  WHERE id = p_session_id
    AND token_hash = p_token_hash
    AND closed_at IS NULL
    AND expires_at > p_now
  RETURNING true INTO v_closed;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_not_found_or_closed';
  END IF;

  RETURN v_closed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_demo_operation(
  p_session_id uuid,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_operation_count integer;
BEGIN
  UPDATE public.demo_sessions
  SET operation_count = operation_count + 1
  WHERE id = p_session_id
    AND closed_at IS NULL
    AND expires_at > p_now
    AND operation_count < operation_limit
  RETURNING operation_count INTO v_operation_count;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.demo_sessions WHERE id = p_session_id) THEN
      IF EXISTS (
        SELECT 1 FROM public.demo_sessions
        WHERE id = p_session_id AND operation_count >= operation_limit
      ) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_operation_limit_reached';
      END IF;
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired_or_closed';
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_not_found';
  END IF;

  RETURN v_operation_count;
END;
$function$;

-- Policies are intentionally deny-by-default for writes. The server adapter
-- sets these transaction-local context values after authenticating the hashed
-- demo cookie and resolving the actor role.
DROP POLICY IF EXISTS demo_sessions_context_select ON public.demo_sessions;
CREATE POLICY demo_sessions_context_select ON public.demo_sessions
  FOR SELECT
  USING (id = public.current_demo_session_id());

DROP POLICY IF EXISTS actors_context_select ON public.actors;
CREATE POLICY actors_context_select ON public.actors
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND (id = public.current_demo_actor_id() OR role = 'system')
  );

DROP POLICY IF EXISTS accounts_context_select ON public.accounts;
CREATE POLICY accounts_context_select ON public.accounts
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND owner_id = public.current_demo_actor_id()
  );

DROP POLICY IF EXISTS recipients_context_select ON public.recipients;
CREATE POLICY recipients_context_select ON public.recipients
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND public.current_demo_role() IN ('customer', 'agent')
  );

DROP POLICY IF EXISTS intents_context_select ON public.intents;
CREATE POLICY intents_context_select ON public.intents
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND (
      (public.current_demo_role() = 'customer' AND customer_id = public.current_demo_actor_id())
      OR (public.current_demo_role() = 'agent' AND agent_id = public.current_demo_actor_id())
    )
  );

DROP POLICY IF EXISTS agent_requests_context_select ON public.agent_requests;
CREATE POLICY agent_requests_context_select ON public.agent_requests
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND (
      (public.current_demo_role() = 'agent' AND agent_id = public.current_demo_actor_id())
      OR (
        public.current_demo_role() = 'customer'
        AND EXISTS (
          SELECT 1 FROM public.intents i
          WHERE i.session_id = agent_requests.session_id
            AND i.id = agent_requests.intent_id
            AND i.customer_id = public.current_demo_actor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS approvals_context_select ON public.approvals;
CREATE POLICY approvals_context_select ON public.approvals
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND actor_id = public.current_demo_actor_id()
  );

DROP POLICY IF EXISTS ledger_transactions_context_select ON public.ledger_transactions;
CREATE POLICY ledger_transactions_context_select ON public.ledger_transactions
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND EXISTS (
      SELECT 1 FROM public.intents i
      WHERE i.session_id = ledger_transactions.session_id
        AND i.id = ledger_transactions.intent_id
        AND (
          (public.current_demo_role() = 'customer' AND i.customer_id = public.current_demo_actor_id())
          OR (public.current_demo_role() = 'agent' AND i.agent_id = public.current_demo_actor_id())
        )
    )
  );

DROP POLICY IF EXISTS ledger_entries_context_select ON public.ledger_entries;
CREATE POLICY ledger_entries_context_select ON public.ledger_entries
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND EXISTS (
      SELECT 1
      FROM public.ledger_transactions lt
      JOIN public.intents i
        ON i.session_id = lt.session_id AND i.id = lt.intent_id
      WHERE lt.session_id = ledger_entries.session_id
        AND lt.id = ledger_entries.ledger_transaction_id
        AND (
          (public.current_demo_role() = 'customer' AND i.customer_id = public.current_demo_actor_id())
          OR (public.current_demo_role() = 'agent' AND i.agent_id = public.current_demo_actor_id())
        )
    )
  );

DROP POLICY IF EXISTS idempotency_context_select ON public.idempotency_keys;
CREATE POLICY idempotency_context_select ON public.idempotency_keys
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND actor_id = public.current_demo_actor_id()
  );

DROP POLICY IF EXISTS audit_events_context_select ON public.audit_events;
CREATE POLICY audit_events_context_select ON public.audit_events
  FOR SELECT
  USING (
    session_id = public.current_demo_session_id()
    AND (
      actor_id = public.current_demo_actor_id()
      OR EXISTS (
        SELECT 1 FROM public.intents i
        WHERE i.session_id = audit_events.session_id
          AND i.id = audit_events.intent_id
          AND (
            (public.current_demo_role() = 'customer' AND i.customer_id = public.current_demo_actor_id())
            OR (public.current_demo_role() = 'agent' AND i.agent_id = public.current_demo_actor_id())
          )
      )
    )
  );

REVOKE ALL ON FUNCTION public.assert_demo_context(uuid, uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_demo_session(text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_demo_session(uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_demo_operation(uuid, timestamptz) FROM PUBLIC;

-- Direct table access remains unavailable to browser roles. The server-only
-- adapter will receive narrowly scoped execution rights when it is installed.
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
        'REVOKE ALL ON FUNCTION public.assert_demo_context(uuid, uuid, text, timestamptz) FROM %I',
        role_name
      );
      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.create_demo_session(text, text, timestamptz) FROM %I',
        role_name
      );
      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.close_demo_session(uuid, text, timestamptz) FROM %I',
        role_name
      );
      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.consume_demo_operation(uuid, timestamptz) FROM %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$security$;
