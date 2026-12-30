-- B2 follow-up: qualify the customer pairing upsert's conflict target. The
-- function output column is named session_id, so a column-list conflict target
-- can otherwise collide with the PL/pgSQL variable.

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
  ON CONFLICT ON CONSTRAINT demo_pairing_tokens_session_id_key DO UPDATE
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

REVOKE ALL ON FUNCTION public.create_demo_pairing_token(uuid, text, text, timestamptz) FROM PUBLIC;

DO $server_grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['service_role', 'amplify']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.create_demo_pairing_token(uuid, text, text, timestamptz) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$server_grants$;
