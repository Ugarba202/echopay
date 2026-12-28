-- B2: grant only the server-side session lifecycle functions to Amplify's
-- local server role. Browser roles remain denied and the ledger commit
-- function remains ungranted until its B3 API path is implemented.

DO $server_grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'amplify') THEN
    GRANT EXECUTE ON FUNCTION public.assert_demo_context(uuid, uuid, text, timestamptz) TO amplify;
    GRANT EXECUTE ON FUNCTION public.create_demo_session(text, text, timestamptz) TO amplify;
    GRANT EXECUTE ON FUNCTION public.close_demo_session(uuid, text, timestamptz) TO amplify;
    GRANT EXECUTE ON FUNCTION public.consume_demo_operation(uuid, timestamptz) TO amplify;
  END IF;
END;
$server_grants$;
