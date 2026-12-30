-- B2: separate customer and agent bearer cookies while retaining one scoped
-- synthetic session. A role token is still only a demo-session credential;
-- it is never treated as real identity or caller authentication.

CREATE TABLE public.demo_actor_tokens (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.demo_sessions(id),
  actor_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('customer', 'agent')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, role),
  FOREIGN KEY (session_id, actor_id)
    REFERENCES public.actors(session_id, id)
);

CREATE INDEX demo_actor_tokens_session_idx
  ON public.demo_actor_tokens (session_id, role);

ALTER TABLE public.demo_actor_tokens ENABLE ROW LEVEL SECURITY;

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
      closed_at = NULL
  RETURNING id, demo_actor_tokens.session_id, demo_actor_tokens.actor_id,
            demo_actor_tokens.role, demo_actor_tokens.expires_at
  INTO token_id, session_id, actor_id, role, expires_at;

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

  UPDATE public.demo_actor_tokens
  SET closed_at = p_now
  WHERE session_id = p_session_id AND closed_at IS NULL;

  RETURN v_closed;
END;
$function$;

REVOKE ALL ON TABLE public.demo_actor_tokens FROM PUBLIC;
REVOKE ALL ON FUNCTION public.issue_demo_actor_token(uuid, uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_demo_session(uuid, text, timestamptz) FROM PUBLIC;

DO $server_grants$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['service_role', 'amplify']::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.assert_demo_context(uuid, uuid, text, timestamptz), public.create_demo_session(text, text, timestamptz), public.close_demo_session(uuid, text, timestamptz), public.consume_demo_operation(uuid, timestamptz), public.issue_demo_actor_token(uuid, uuid, text, timestamptz) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END;
$server_grants$;
