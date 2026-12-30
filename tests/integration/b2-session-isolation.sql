-- B2 acceptance tests executed as the non-bypass server role.
-- The shell script seeds two fixed synthetic sessions as amplify_admin, then
-- runs this file as the local Amplify runtime role so PostgreSQL RLS is real.

\set ON_ERROR_STOP on

BEGIN;

-- The server can create a fresh isolated session through the narrow function
-- grant, but it cannot insert directly into the session tables.
SELECT *
FROM public.create_demo_session(
  repeat('c', 64),
  'ha',
  '2026-12-28 12:00:00+00'
)\gset c_

SELECT set_config('echopay.test_c_session_id', :'c_session_id', true);
SELECT set_config('echopay.test_c_customer_id', :'c_customer_id', true);
SELECT set_config('echopay.test_a_session_id', '00000000-0000-0000-0000-000000000a01', true);
SELECT set_config('echopay.test_a_customer_id', '00000000-0000-0000-0000-000000000a02', true);
SELECT set_config('echopay.test_a_agent_id', '00000000-0000-0000-0000-000000000a03', true);
SELECT set_config('echopay.test_a_recipient_id', '00000000-0000-0000-0000-000000000a20', true);
SELECT set_config('echopay.test_b_session_id', '00000000-0000-0000-0000-000000000b01', true);
SELECT set_config('echopay.test_b_customer_id', '00000000-0000-0000-0000-000000000b02', true);
SELECT set_config('echopay.test_b_agent_id', '00000000-0000-0000-0000-000000000b03', true);

SELECT set_config('echopay.session_id', current_setting('echopay.test_c_session_id'), true);
SELECT set_config('echopay.actor_id', current_setting('echopay.test_c_customer_id'), true);
SELECT set_config('echopay.role', 'customer', true);

DO $test$
BEGIN
  IF (SELECT alias FROM public.recipients WHERE session_id = current_setting('echopay.test_c_session_id')::uuid) <> 'Musa Bello' THEN
    RAISE EXCEPTION 'new session recipient seed is not deterministic';
  END IF;
  IF (SELECT count(*) FROM public.accounts WHERE session_id = current_setting('echopay.test_c_session_id')::uuid) <> 1 THEN
    RAISE EXCEPTION 'customer should see only its seeded account';
  END IF;
END;
$test$;

SELECT set_config('echopay.session_id', current_setting('echopay.test_a_session_id'), true);
SELECT set_config('echopay.actor_id', current_setting('echopay.test_a_customer_id'), true);
SELECT set_config('echopay.role', 'customer', true);

DO $test$
BEGIN
  IF (SELECT count(*) FROM public.demo_sessions) <> 1 THEN
    RAISE EXCEPTION 'customer can see a different session';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.actors
    WHERE session_id = current_setting('echopay.test_a_session_id')::uuid
      AND role = 'agent'
  ) THEN
    RAISE EXCEPTION 'customer can see the assigned agent actor row';
  END IF;
  IF (SELECT count(*) FROM public.intents) <> 0 THEN
    RAISE EXCEPTION 'customer can see another session intent';
  END IF;
  IF (SELECT count(*) FROM public.accounts) <> 1 THEN
    RAISE EXCEPTION 'customer can see accounts outside their ownership';
  END IF;
END;
$test$;

DO $test$
BEGIN
  INSERT INTO public.intents (
    id, session_id, customer_id, type, recipient_id, amount_minor, fee_minor,
    currency, quote_version, quote_digest, status, expires_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000a21',
    current_setting('echopay.test_a_session_id')::uuid,
    current_setting('echopay.test_a_customer_id')::uuid,
    'transfer',
    current_setting('echopay.test_a_recipient_id')::uuid,
    100000,
    1000,
    'NGN',
    1,
    repeat('d', 64),
    'CREATED',
    '2099-01-01 00:00:00+00'
  );
  RAISE EXCEPTION 'server role unexpectedly inserted an intent directly';
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END;
$test$;

SELECT set_config('echopay.session_id', current_setting('echopay.test_b_session_id'), true);
SELECT set_config('echopay.actor_id', current_setting('echopay.test_b_agent_id'), true);
SELECT set_config('echopay.role', 'agent', true);

DO $test$
BEGIN
  IF (SELECT count(*) FROM public.intents) <> 0 THEN
    RAISE EXCEPTION 'agent can see a customer transfer intent';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.accounts
    WHERE owner_id = current_setting('echopay.test_b_agent_id')::uuid
  ) THEN
    RAISE EXCEPTION 'agent cannot see the assigned agent account';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.accounts
    WHERE owner_id = current_setting('echopay.test_b_customer_id')::uuid
  ) THEN
    RAISE EXCEPTION 'agent can see the customer account';
  END IF;
END;
$test$;

SELECT set_config('echopay.session_id', current_setting('echopay.test_c_session_id'), true);
SELECT set_config('echopay.actor_id', current_setting('echopay.test_c_customer_id'), true);
SELECT set_config('echopay.role', 'customer', true);
SELECT public.consume_demo_operation(current_setting('echopay.test_c_session_id')::uuid, '2026-12-28 12:01:00+00');

DO $test$
BEGIN
  IF (SELECT operation_count FROM public.demo_sessions) <> 1 THEN
    RAISE EXCEPTION 'operation count was not incremented atomically';
  END IF;
END;
$test$;

-- Lifecycle functions are server-owned and enforce quota/closure separately
-- from browser-context reads. The first operation already ran above, so 49
-- more successful calls reach the exact default limit of 50.
DO $test$
DECLARE
  v_index integer;
  v_operation_count integer;
BEGIN
  FOR v_index IN 1..49 LOOP
    v_operation_count := public.consume_demo_operation(
      current_setting('echopay.test_c_session_id')::uuid,
      '2026-12-28 12:02:00+00'
    );
  END LOOP;

  PERFORM public.consume_demo_operation(
    current_setting('echopay.test_c_session_id')::uuid,
    '2026-12-28 12:02:00+00'
  );
  RAISE EXCEPTION 'operation limit was not enforced';
EXCEPTION WHEN SQLSTATE 'P0001' THEN
  IF SQLERRM <> 'demo_operation_limit_reached' THEN
    RAISE;
  END IF;
END;
$test$;

-- A customer can create one short-lived pairing code; redeeming it once
-- creates the independently scoped agent token and rejects replay.
SELECT *
FROM public.create_demo_pairing_token(
  current_setting('echopay.test_c_session_id')::uuid,
  repeat('c', 64),
  repeat('d', 64),
  '2026-12-28 12:02:30+00'
)
\gset pairing_

SELECT *
FROM public.redeem_demo_pairing_token(
  repeat('d', 64),
  repeat('e', 64),
  '2026-12-28 12:02:31+00'
)
\gset redeemed_

DO $test$
DECLARE
  v_message text;
BEGIN
  BEGIN
    PERFORM public.redeem_demo_pairing_token(
      repeat('d', 64),
      repeat('f', 64),
      '2026-12-28 12:02:32+00'
    );
    RAISE EXCEPTION 'pairing token replay was accepted';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'demo_pairing_invalid_or_expired' THEN
      RAISE;
    END IF;
  END;
END;
$test$;

SELECT public.close_demo_session(
  current_setting('echopay.test_c_session_id')::uuid,
  repeat('c', 64),
  '2026-12-28 12:03:00+00'
);

DO $test$
BEGIN
  PERFORM public.assert_demo_context(
    current_setting('echopay.test_c_session_id')::uuid,
    current_setting('echopay.test_c_customer_id')::uuid,
    'customer',
    '2026-12-28 12:04:00+00'
  );
  RAISE EXCEPTION 'closed session context was accepted';
EXCEPTION WHEN SQLSTATE 'P0001' THEN
  IF SQLERRM <> 'demo_session_expired_or_closed' THEN
    RAISE;
  END IF;
END;
$test$;

ROLLBACK;

SELECT 'B2 PostgreSQL session, seed, RLS, role, and quota tests passed.' AS result;
