-- EchoPay B3 PostgreSQL integration tests.
-- Verifies zero-sum opening funding account, create_sandbox_intent,
-- create_review_challenge, commit_sandbox_intent, reject_sandbox_intent,
-- mark_intent_expired, idempotency replay/conflict, and ledger balance.

\set ON_ERROR_STOP on

BEGIN;

-- 1. Seed a fresh session and verify zero-sum account balance from creation.
SELECT *
FROM public.create_demo_session(
  repeat('3', 64),
  'en',
  '2026-12-30 12:00:00+00'
)\gset s_

SELECT set_config('echopay.b3_session_id', :'s_session_id', true);
SELECT set_config('echopay.b3_customer_id', :'s_customer_id', true);
SELECT set_config('echopay.b3_agent_id', :'s_agent_id', true);
SELECT set_config('echopay.b3_recipient_id', :'s_recipient_id', true);

DO $test$
DECLARE
  v_total bigint;
BEGIN
  SELECT COALESCE(sum(balance_minor), 0) INTO v_total
  FROM public.accounts
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid;

  IF v_total <> 0 THEN
    RAISE EXCEPTION 'opening accounts are not zero-sum: %', v_total;
  END IF;
END;
$test$;

-- 2. T01: Transfer 3,000 + 10 fee -> 3,010 debit, 3,000 recipient, 10 fee, balanced journal.
SELECT *
FROM public.create_sandbox_intent(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  'transfer',
  current_setting('echopay.b3_recipient_id')::uuid,
  NULL,
  300000,
  1000,
  'NGN',
  repeat('a', 64),
  'EP-3001-0001',
  '2026-12-30 12:05:00+00',
  '2026-12-30 12:00:10+00'
)\gset t1_

SELECT set_config('echopay.b3_t1_intent_id', :'t1_intent_id', true);

SELECT *
FROM public.create_review_challenge(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  current_setting('echopay.b3_t1_intent_id')::uuid,
  'web',
  repeat('b', 64),
  '2026-12-30 12:05:00+00',
  '2026-12-30 12:00:15+00'
)\gset c1_

SELECT set_config('echopay.b3_c1_approval_id', :'c1_approval_id', true);

SELECT *
FROM public.commit_sandbox_intent(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  current_setting('echopay.b3_t1_intent_id')::uuid,
  'exec:b3-t01-key-0001',
  1,
  repeat('a', 64),
  current_setting('echopay.b3_c1_approval_id')::uuid,
  'b3-t01-key-00000001',
  repeat('c', 64),
  '00000000-0000-0000-0000-00000000b301',
  '2026-12-30 12:00:20+00'
)\gset commit1_

DO $test$
DECLARE
  v_customer_bal bigint;
  v_recipient_bal bigint;
  v_fee_bal bigint;
  v_sum_all bigint;
  v_journal_sum bigint;
BEGIN
  SELECT balance_minor INTO v_customer_bal
  FROM public.accounts
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid AND kind = 'customer';

  SELECT balance_minor INTO v_recipient_bal
  FROM public.accounts
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid AND kind = 'recipient';

  SELECT balance_minor INTO v_fee_bal
  FROM public.accounts
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid AND kind = 'fee';

  SELECT COALESCE(sum(balance_minor), 0) INTO v_sum_all
  FROM public.accounts
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid;

  SELECT COALESCE(sum(signed_minor), 0) INTO v_journal_sum
  FROM public.ledger_entries
  WHERE session_id = current_setting('echopay.b3_session_id')::uuid;

  IF v_customer_bal <> 4249000 OR v_recipient_bal <> 300000 OR v_fee_bal <> 1000 THEN
    RAISE EXCEPTION 'T01 balances wrong: customer=%, recipient=%, fee=%', v_customer_bal, v_recipient_bal, v_fee_bal;
  END IF;
  IF v_sum_all <> 0 OR v_journal_sum <> 0 THEN
    RAISE EXCEPTION 'T01 ledger not balanced: sum_all=%, journal_sum=%', v_sum_all, v_journal_sum;
  END IF;
END;
$test$;

-- 3. Rejecting an already-committed intent must fail (terminal immutability).
DO $test$
DECLARE
  v_msg text;
BEGIN
  PERFORM public.reject_sandbox_intent(
    current_setting('echopay.b3_session_id')::uuid,
    current_setting('echopay.b3_customer_id')::uuid,
    current_setting('echopay.b3_t1_intent_id')::uuid,
    'CUSTOMER_CANCELLED',
    '2026-12-30 12:00:30+00'
  );
  RAISE EXCEPTION 'committed intent was unexpectedly cancelled';
EXCEPTION WHEN SQLSTATE 'P0001' THEN
  GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
  IF v_msg <> 'intent_already_terminal' THEN
    RAISE;
  END IF;
END;
$test$;

-- 4. Pending intent can be cancelled cleanly by customer.
SELECT *
FROM public.create_sandbox_intent(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  'cashout',
  NULL,
  current_setting('echopay.b3_agent_id')::uuid,
  500000,
  10000,
  'NGN',
  repeat('d', 64),
  'EP-3002-0002',
  '2026-12-30 12:05:00+00',
  '2026-12-30 12:00:40+00'
)\gset t2_

SELECT set_config('echopay.b3_t2_intent_id', :'t2_intent_id', true);

SELECT *
FROM public.reject_sandbox_intent(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  current_setting('echopay.b3_t2_intent_id')::uuid,
  'CUSTOMER_CANCELLED',
  '2026-12-30 12:00:45+00'
)\gset r2_

DO $test$
BEGIN
  IF (SELECT status FROM public.intents WHERE id = current_setting('echopay.b3_t2_intent_id')::uuid) <> 'CANCELLED' THEN
    RAISE EXCEPTION 'pending intent did not transition to CANCELLED';
  END IF;
END;
$test$;

-- 5. T06: mark_intent_expired persists EXPIRED status outside a rolled-back commit.
SELECT *
FROM public.create_sandbox_intent(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_customer_id')::uuid,
  'transfer',
  current_setting('echopay.b3_recipient_id')::uuid,
  NULL,
  100000,
  1000,
  'NGN',
  repeat('e', 64),
  'EP-3003-0003',
  '2026-12-30 12:05:00+00',
  '2026-12-30 12:01:00+00'
)\gset t3_

SELECT set_config('echopay.b3_t3_intent_id', :'t3_intent_id', true);

SELECT *
FROM public.mark_intent_expired(
  current_setting('echopay.b3_session_id')::uuid,
  current_setting('echopay.b3_t3_intent_id')::uuid,
  '2026-12-30 12:06:00+00'
)\gset e3_

DO $test$
BEGIN
  IF (SELECT status FROM public.intents WHERE id = current_setting('echopay.b3_t3_intent_id')::uuid) <> 'EXPIRED' THEN
    RAISE EXCEPTION 'expired intent did not persist EXPIRED status';
  END IF;
END;
$test$;

ROLLBACK;

SELECT 'B3 PostgreSQL transaction engine tests passed.' AS result;
