-- B2 follow-up: qualify the role-token RETURNING lookup so PL/pgSQL output
-- variables cannot collide with table column names.

CREATE OR REPLACE FUNCTION public.issue_demo_actor_token(
  p_session_id uuid,
  p_actor_id uuid,
  p_token_hash text,
  p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS TABLE (
  token_id uuid,
  session_id uuid,
  actor_id uuid,
  role text,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_actor public.actors%ROWTYPE;
  v_session public.demo_sessions%ROWTYPE;
  v_token_id uuid := gen_random_uuid();
  v_expires_at timestamptz;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64
     OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_demo_token_hash';
  END IF;

  SELECT * INTO v_session
  FROM public.demo_sessions
  WHERE id = p_session_id
  FOR SHARE;

  IF NOT FOUND OR v_session.closed_at IS NOT NULL OR v_session.expires_at <= p_now THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'demo_session_expired_or_closed';
  END IF;

  SELECT * INTO v_actor
  FROM public.actors
  WHERE session_id = p_session_id AND id = p_actor_id
  FOR SHARE;

  IF NOT FOUND OR v_actor.role NOT IN ('customer', 'agent') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'demo_actor_role_mismatch';
  END IF;

  v_expires_at := LEAST(v_session.expires_at, p_now + interval '24 hours');

  INSERT INTO public.demo_actor_tokens (
    id, session_id, actor_id, role, token_hash, expires_at, closed_at
  ) VALUES (
    v_token_id, p_session_id, p_actor_id, v_actor.role, p_token_hash,
    v_expires_at, NULL
  )
  ON CONFLICT (session_id, role) DO UPDATE
  SET actor_id = EXCLUDED.actor_id,
      token_hash = EXCLUDED.token_hash,
      expires_at = EXCLUDED.expires_at,
      closed_at = NULL;

  SELECT t.id, t.session_id, t.actor_id, t.role, t.expires_at
  INTO token_id, session_id, actor_id, role, expires_at
  FROM public.demo_actor_tokens AS t
  WHERE t.id = v_token_id
     OR (t.session_id = p_session_id AND t.role = v_actor.role);

  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.issue_demo_actor_token(uuid, uuid, text, timestamptz) FROM PUBLIC;

DO $server_grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['service_role', 'amplify']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.issue_demo_actor_token(uuid, uuid, text, timestamptz) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$server_grants$;
