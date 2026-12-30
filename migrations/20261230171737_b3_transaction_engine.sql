-- EchoPay B3 transaction engine: intent creation, review challenge issuance,
-- cancellation, expiry transition, zero-sum opening funding account, and
-- server-only execution grants for atomic sandbox posting.
--
-- All functions remain revoked from PUBLIC, anon, and authenticated. Only the
-- server runtime roles (service_role, amplify) receive execute grants.

ALTER TABLE public.intents
  ADD COLUMN IF NOT EXISTS reference_code text
  CHECK (reference_code IS NULL OR reference_code ~ '^EP-[0-9]{4}-[0-9]{4}$');

CREATE UNIQUE INDEX IF NOT EXISTS intents_session_reference_code_idx
  ON public.intents (session_id, reference_code)
  WHERE reference_code IS NOT NULL;

-- Update create_demo_session to include the system funding offset account
-- (-4,550,000 kobo) so SUM(accounts.balance_minor) = 0 per session from seed.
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
  v_system_account_id uuid := gen_random_uuid();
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
    (v_fee_account_id, v_session_id, v_system_actor_id, 'fee', 'NGN', 0),
    (v_system_account_id, v_session_id, NULL, 'system', 'NGN', -4550000);

  INSERT INTO public.recipients (id, session_id, alias, account_id)
  VALUES (v_recipient_id, v_session_id, 'Musa Bello', v_recipient_account_id);

  INSERT INTO public.audit_events (
    session_id, actor_id, action, metadata
  ) VALUES (
    v_session_id,
    v_system_actor_id,
    'DEMO_SESSION_CREATED',
    jsonb_build_object('seedVersion', 2, 'locale', p_locale)
  );

  RETURN QUERY
  SELECT v_session_id, v_expires_at, v_customer_id, v_agent_id,
         v_system_actor_id, v_recipient_id, v_customer_account_id,
         v_agent_account_id, v_recipient_account_id, v_fee_account_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_sandbox_intent(
  p_session_id uuid,
  p_customer_id uuid,
  p_type text,
  p_recipient_id uuid,
  p_agent_id uuid,
  p_amount_minor bigint,
  p_fee_minor bigint,
  p_currency text,
  p_quote_digest text,
  p_reference_code text,
  p_expires_at timestamptz,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  intent_id uuid,
  reference_code text,
  type text,
  status text,
  amount_minor bigint,
  fee_minor bigint,
  currency text,
  quote_version integer,
  quote_digest text,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_intent_id uuid := gen_random_uuid();
  v_status text;
  v_created_at timestamptz;
BEGIN
  IF p_session_id IS NULL OR p_customer_id IS NULL
     OR p_type NOT IN ('transfer', 'cashout')
     OR p_amount_minor IS NULL OR p_amount_minor <= 0
     OR p_fee_minor IS NULL OR p_fee_minor < 0
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
     OR p_quote_digest IS NULL OR length(p_quote_digest) <> 64
     OR p_expires_at IS NULL OR p_expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_intent_input';
  END IF;

  PERFORM public.assert_demo_context(p_session_id, p_customer_id, 'customer', p_now);
  PERFORM public.consume_demo_operation(p_session_id, p_now);

  IF p_type = 'transfer' THEN
    IF p_recipient_id IS NULL OR p_agent_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_intent_input';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.recipients AS r
      WHERE r.session_id = p_session_id AND r.id = p_recipient_id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'recipient_not_found';
    END IF;
    v_status := 'REVIEW_READY';
  ELSE
    IF p_agent_id IS NULL OR p_recipient_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_intent_input';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.actors AS a
      WHERE a.session_id = p_session_id AND a.id = p_agent_id AND a.role = 'agent'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'agent_not_found';
    END IF;
    v_status := 'AWAITING_AGENT';
  END IF;

  INSERT INTO public.intents (
    id, session_id, customer_id, type, recipient_id, agent_id,
    amount_minor, fee_minor, currency, quote_version, quote_digest,
    status, reference_code, expires_at, created_at, updated_at
  ) VALUES (
    v_intent_id, p_session_id, p_customer_id, p_type, p_recipient_id, p_agent_id,
    p_amount_minor, p_fee_minor, p_currency, 1, p_quote_digest,
    v_status, p_reference_code, p_expires_at, p_now, p_now
  )
  RETURNING public.intents.created_at INTO v_created_at;

  INSERT INTO public.audit_events (
    session_id, actor_id, intent_id, action, reason_code, metadata, created_at
  ) VALUES (
    p_session_id, p_customer_id, v_intent_id, 'INTENT_CREATED', NULL,
    jsonb_build_object(
      'type', p_type,
      'status', v_status,
      'amountMinor', p_amount_minor,
      'feeMinor', p_fee_minor,
      'currency', p_currency,
      'referenceCode', p_reference_code
    ),
    p_now
  );

  intent_id := v_intent_id;
  reference_code := p_reference_code;
  type := p_type;
  status := v_status;
  amount_minor := p_amount_minor;
  fee_minor := p_fee_minor;
  currency := p_currency;
  quote_version := 1;
  quote_digest := p_quote_digest;
  expires_at := p_expires_at;
  created_at := v_created_at;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_review_challenge(
  p_session_id uuid,
  p_customer_id uuid,
  p_intent_id uuid,
  p_channel text,
  p_challenge_hash text,
  p_expires_at timestamptz,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  approval_id uuid,
  intent_id uuid,
  quote_version integer,
  quote_digest text,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_intent public.intents%ROWTYPE;
  v_existing public.approvals%ROWTYPE;
  v_approval_id uuid := gen_random_uuid();
  v_effective_expiry timestamptz;
BEGIN
  IF p_channel NOT IN ('web', 'voice-simulator')
     OR p_challenge_hash IS NULL OR length(p_challenge_hash) <> 64
     OR p_challenge_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_review_challenge';
  END IF;

  PERFORM public.assert_demo_context(p_session_id, p_customer_id, 'customer', p_now);

  SELECT i.* INTO v_intent
  FROM public.intents AS i
  WHERE i.session_id = p_session_id AND i.id = p_intent_id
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
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_expired';
  END IF;

  v_effective_expiry := LEAST(v_intent.expires_at, p_expires_at);

  SELECT a.* INTO v_existing
  FROM public.approvals AS a
  WHERE a.session_id = p_session_id
    AND a.intent_id = p_intent_id
    AND a.quote_version = v_intent.quote_version
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'approval_expired_or_consumed';
    END IF;

    UPDATE public.approvals AS a
    SET channel = p_channel,
        review_challenge_hash = p_challenge_hash,
        authenticated_at = p_now,
        expires_at = v_effective_expiry
    WHERE a.id = v_existing.id;

    v_approval_id := v_existing.id;
  ELSE
    INSERT INTO public.approvals (
      id, session_id, intent_id, quote_version, quote_digest,
      actor_id, channel, review_challenge_hash, authenticated_at, expires_at
    ) VALUES (
      v_approval_id, p_session_id, p_intent_id, v_intent.quote_version,
      v_intent.quote_digest, p_customer_id, p_channel, p_challenge_hash,
      p_now, v_effective_expiry
    );
  END IF;

  approval_id := v_approval_id;
  intent_id := v_intent.id;
  quote_version := v_intent.quote_version;
  quote_digest := v_intent.quote_digest;
  expires_at := v_effective_expiry;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_sandbox_intent(
  p_session_id uuid,
  p_customer_id uuid,
  p_intent_id uuid,
  p_reason_code text DEFAULT 'CUSTOMER_CANCELLED',
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  intent_id uuid,
  status text,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_intent public.intents%ROWTYPE;
BEGIN
  PERFORM public.assert_demo_context(p_session_id, p_customer_id, 'customer', p_now);

  SELECT i.* INTO v_intent
  FROM public.intents AS i
  WHERE i.session_id = p_session_id AND i.id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_not_found';
  END IF;

  IF v_intent.customer_id <> p_customer_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'intent_customer_mismatch';
  END IF;

  IF v_intent.status NOT IN ('CREATED', 'AWAITING_AGENT', 'REVIEW_READY') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_already_terminal';
  END IF;

  UPDATE public.intents AS i
  SET status = 'CANCELLED', version = i.version + 1, updated_at = p_now
  WHERE i.session_id = p_session_id AND i.id = p_intent_id;

  INSERT INTO public.audit_events (
    session_id, actor_id, intent_id, action, reason_code, metadata, created_at
  ) VALUES (
    p_session_id, p_customer_id, p_intent_id, 'INTENT_CANCELLED',
    COALESCE(p_reason_code, 'CUSTOMER_CANCELLED'),
    jsonb_build_object('previousStatus', v_intent.status),
    p_now
  );

  intent_id := p_intent_id;
  status := 'CANCELLED';
  updated_at := p_now;
  RETURN NEXT;
END;
$function$;

-- Persists EXPIRED status outside a rolled-back commit attempt.
CREATE OR REPLACE FUNCTION public.mark_intent_expired(
  p_session_id uuid,
  p_intent_id uuid,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  intent_id uuid,
  status text,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_intent public.intents%ROWTYPE;
BEGIN
  SELECT i.* INTO v_intent
  FROM public.intents AS i
  WHERE i.session_id = p_session_id AND i.id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intent_not_found';
  END IF;

  IF v_intent.status IN ('CREATED', 'AWAITING_AGENT', 'REVIEW_READY')
     AND v_intent.expires_at <= p_now THEN
    UPDATE public.intents AS i
    SET status = 'EXPIRED', version = i.version + 1, updated_at = p_now
    WHERE i.session_id = p_session_id AND i.id = p_intent_id;

    INSERT INTO public.audit_events (
      session_id, actor_id, intent_id, action, reason_code, metadata, created_at
    ) VALUES (
      p_session_id, v_intent.customer_id, p_intent_id, 'INTENT_EXPIRED',
      'QUOTE_EXPIRED',
      jsonb_build_object('previousStatus', v_intent.status),
      p_now
    );

    intent_id := p_intent_id;
    status := 'EXPIRED';
    updated_at := p_now;
  ELSE
    intent_id := p_intent_id;
    status := v_intent.status;
    updated_at := v_intent.updated_at;
  END IF;

  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_demo_session(text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_sandbox_intent(uuid, uuid, text, uuid, uuid, bigint, bigint, text, text, text, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_review_challenge(uuid, uuid, uuid, text, text, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_sandbox_intent(uuid, uuid, uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_intent_expired(uuid, uuid, timestamptz) FROM PUBLIC;

DO $b3_grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.create_sandbox_intent(uuid, uuid, text, uuid, uuid, bigint, bigint, text, text, text, timestamptz, timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.create_review_challenge(uuid, uuid, uuid, text, text, timestamptz, timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.reject_sandbox_intent(uuid, uuid, uuid, text, timestamptz) FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.mark_intent_expired(uuid, uuid, timestamptz) FROM %I', role_name);
    END IF;
  END LOOP;

  FOREACH role_name IN ARRAY ARRAY['service_role', 'amplify']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.create_demo_session(text, text, timestamptz), public.create_sandbox_intent(uuid, uuid, text, uuid, uuid, bigint, bigint, text, text, text, timestamptz, timestamptz), public.create_review_challenge(uuid, uuid, uuid, text, text, timestamptz, timestamptz), public.reject_sandbox_intent(uuid, uuid, uuid, text, timestamptz), public.mark_intent_expired(uuid, uuid, timestamptz), public.commit_sandbox_intent(uuid, uuid, uuid, text, integer, text, uuid, text, text, uuid, timestamptz) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$b3_grants$;
