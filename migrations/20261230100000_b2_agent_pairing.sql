-- B2: deliberate one-time customer-to-agent pairing.
-- The pairing token is short-lived, single-use, session-scoped, and stored only
-- as a hash. Redeeming it atomically consumes the token and issues the agent
-- role token hash for the separate agent browser.

CREATE TABLE public.demo_pairing_tokens (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  agent_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id),
  FOREIGN KEY (session_id, agent_id)
    REFERENCES public.actors(session_id, id)
);

CREATE INDEX demo_pairing_tokens_expiry_idx
  ON public.demo_pairing_tokens (expires_at)
  WHERE consumed_at IS NULL;

ALTER TABLE public.demo_pairing_tokens ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_demo_pairing_token(
  p_session_id uuid,
  p_customer_token_hash text,
  p_token_hash text,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  token_id uuid,
  session_id uuid,
  agent_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_session public.demo_sessions%ROWTYPE;
  v_agent_id uuid;
  v_token_id uuid := gen_random_uuid();
  v_expires_at timestamptz;
BEGIN
  IF p_customer_token_hash IS NULL OR length(trim(p_customer_token_hash)) <> 64
     OR p_customer_token_hash !~ '^[a-f0-9]{64}$'
     OR p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64
     OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_demo_token_hash';
  END IF;

  SELECT s.* INTO v_session
  FROM public.demo_sessions AS s
  WHERE s.id = p_session_id
    AND s.token_hash = p_customer_token_hash
  FOR SHARE;

  IF NOT FOUND OR v_session.closed_at IS NOT NULL OR v_session.expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired_or_closed';
  END IF;

  SELECT a.id INTO v_agent_id
  FROM public.actors AS a
  WHERE a.session_id = p_session_id AND a.role = 'agent'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'demo_actor_role_mismatch';
  END IF;

  v_expires_at := LEAST(v_session.expires_at, p_now + interval '10 minutes');

  INSERT INTO public.demo_pairing_tokens (
    id, session_id, agent_id, token_hash, expires_at, consumed_at
  ) VALUES (
    v_token_id, p_session_id, v_agent_id, p_token_hash, v_expires_at, NULL
  )
  ON CONFLICT (session_id) DO UPDATE
  SET agent_id = EXCLUDED.agent_id,
      token_hash = EXCLUDED.token_hash,
      expires_at = EXCLUDED.expires_at,
      consumed_at = NULL,
      created_at = p_now;

  SELECT t.id, t.session_id, t.agent_id, t.expires_at
  INTO token_id, session_id, agent_id, expires_at
  FROM public.demo_pairing_tokens AS t
  WHERE t.session_id = p_session_id;

  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_demo_pairing_token(
  p_token_hash text,
  p_agent_token_hash text,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  session_id uuid,
  agent_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_session public.demo_sessions%ROWTYPE;
  v_pairing_expires_at timestamptz;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64
     OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_agent_token_hash IS NULL OR length(trim(p_agent_token_hash)) <> 64
     OR p_agent_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_demo_token_hash';
  END IF;

  UPDATE public.demo_pairing_tokens AS t
  SET consumed_at = p_now
  WHERE t.token_hash = p_token_hash
    AND t.consumed_at IS NULL
    AND t.expires_at > p_now;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_pairing_invalid_or_expired';
  END IF;

  SELECT t.session_id, t.agent_id, t.expires_at
  INTO session_id, agent_id, v_pairing_expires_at
  FROM public.demo_pairing_tokens AS t
  WHERE t.token_hash = p_token_hash;

  SELECT s.* INTO v_session
  FROM public.demo_sessions AS s
  WHERE s.id = session_id
  FOR SHARE;

  IF NOT FOUND OR v_session.closed_at IS NOT NULL OR v_session.expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired_or_closed';
  END IF;

  IF v_pairing_expires_at > v_session.expires_at THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_pairing_invalid_or_expired';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.actors AS a
    WHERE a.session_id = session_id AND a.id = agent_id AND a.role = 'agent'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'demo_actor_role_mismatch';
  END IF;

  PERFORM public.issue_demo_actor_token(
    session_id, agent_id, p_agent_token_hash, p_now
  );

  expires_at := v_session.expires_at;
  RETURN NEXT;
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
  UPDATE public.demo_sessions AS s
  SET closed_at = p_now
  WHERE s.id = p_session_id
    AND s.token_hash = p_token_hash
    AND s.closed_at IS NULL
    AND s.expires_at > p_now
  RETURNING true INTO v_closed;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_not_found_or_closed';
  END IF;

  UPDATE public.demo_actor_tokens AS t
  SET closed_at = p_now
  WHERE t.session_id = p_session_id AND t.closed_at IS NULL;

  UPDATE public.demo_pairing_tokens AS t
  SET consumed_at = p_now
  WHERE t.session_id = p_session_id AND t.consumed_at IS NULL;

  RETURN v_closed;
END;
$function$;

REVOKE ALL ON TABLE public.demo_pairing_tokens FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_demo_pairing_token(uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.redeem_demo_pairing_token(text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_demo_session(uuid, text, timestamptz) FROM PUBLIC;

DO $server_grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['service_role', 'amplify']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.create_demo_pairing_token(uuid, text, text, timestamptz), public.redeem_demo_pairing_token(text, text, timestamptz), public.close_demo_session(uuid, text, timestamptz) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$server_grants$;
