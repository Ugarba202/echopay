-- B0 acceptance tests for the real PostgreSQL migration.
-- Run against an empty database after applying the B0 migration:
-- psql ... -v ON_ERROR_STOP=1 -f tests/integration/b0-atomic-ledger.sql

TRUNCATE TABLE
  public.demo_sessions,
  public.actors,
  public.accounts,
  public.recipients,
  public.intents,
  public.agent_requests,
  public.approvals,
  public.ledger_transactions,
  public.ledger_entries,
  public.idempotency_keys,
  public.audit_events
RESTART IDENTITY CASCADE;

INSERT INTO public.demo_sessions (id, token_hash, expires_at)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'session-token-hash-00000000000000000000000000000001',
  '2099-01-01 00:00:00+00'
);

INSERT INTO public.actors (id, session_id, role, alias, locale)
VALUES
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'customer', 'Amina Customer', 'en'),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'agent', 'Demo Agent', 'en'),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'customer', 'Seeded Recipient', 'en'),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001', 'system', 'Fee Account Owner', 'en');

INSERT INTO public.accounts (id, session_id, owner_id, kind, currency, balance_minor)
VALUES
  ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'customer', 'NGN', 4550000),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'recipient', 'NGN', 0),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'agent', 'NGN', 0),
  ('00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000005', 'fee', 'NGN', 0);

INSERT INTO public.recipients (id, session_id, alias, account_id)
VALUES (
  '00000000-0000-0000-0000-000000000020',
  '00000000-0000-0000-0000-000000000001',
  'Seeded Recipient',
  '00000000-0000-0000-0000-000000000011'
);

-- T01: transfer of 3,000 NGN plus a 10 NGN fee.
INSERT INTO public.intents (
  id, session_id, customer_id, type, recipient_id, amount_minor, fee_minor,
  currency, quote_version, quote_digest, status, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000100',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  'transfer',
  '00000000-0000-0000-0000-000000000020',
  300000,
  1000,
  'NGN',
  1,
  repeat('a', 64),
  'REVIEW_READY',
  '2099-01-01 00:00:00+00'
);

INSERT INTO public.approvals (
  id, session_id, intent_id, quote_version, quote_digest, actor_id, channel,
  review_challenge_hash, authenticated_at, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000200',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000100',
  1,
  repeat('a', 64),
  '00000000-0000-0000-0000-000000000002',
  'web',
  repeat('b', 64),
  '2026-12-26 11:00:00+00',
  '2099-01-01 00:00:00+00'
);

DO $test$
DECLARE
  v_receipt record;
  v_value bigint;
  v_count integer;
  v_status text;
  v_message text;
BEGIN
  SELECT * INTO v_receipt
  FROM public.commit_sandbox_intent(
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000100',
    'execution-transfer-0001',
    1,
    repeat('a', 64),
    '00000000-0000-0000-0000-000000000200',
    'idempotency-transfer-0001',
    repeat('c', 64),
    '00000000-0000-0000-0000-000000000300',
    '2026-12-26 12:00:00+00'
  );

  ASSERT v_receipt.status = 'COMMITTED', 'T01 must commit';
  ASSERT v_receipt.amount_minor = 300000, 'T01 amount must be 300000 kobo';
  ASSERT v_receipt.fee_minor = 1000, 'T01 fee must be 1000 kobo';
  ASSERT v_receipt.total_minor = 301000, 'T01 total must be 301000 kobo';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000010';
  ASSERT v_value = 4249000, 'customer balance after T01 is incorrect';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000011';
  ASSERT v_value = 300000, 'recipient balance after T01 is incorrect';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000013';
  ASSERT v_value = 1000, 'fee balance after T01 is incorrect';

  SELECT COALESCE(sum(signed_minor), 0), count(*)
  INTO v_value, v_count
  FROM public.ledger_entries
  WHERE ledger_transaction_id = '00000000-0000-0000-0000-000000000300';
  ASSERT v_value = 0, 'T01 ledger must balance';
  ASSERT v_count = 3, 'T01 must have debit, credit, and fee entries';

  SELECT status INTO v_status FROM public.intents
  WHERE id = '00000000-0000-0000-0000-000000000100';
  ASSERT v_status = 'COMMITTED', 'T01 intent must be committed';

  -- T07: replaying the same execution key returns the same receipt without
  -- creating a second transaction or changing balances.
  SELECT count(*) INTO v_count
  FROM public.commit_sandbox_intent(
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000100',
    'execution-transfer-0001',
    1,
    repeat('a', 64),
    '00000000-0000-0000-0000-000000000200',
    'idempotency-transfer-0001',
    repeat('c', 64),
    '00000000-0000-0000-0000-000000000301',
    '2026-12-26 12:01:00+00'
  );
  ASSERT v_count = 1, 'T07 replay must return one existing receipt';

  SELECT count(*) INTO v_count FROM public.ledger_transactions;
  ASSERT v_count = 1, 'T07 replay must not create a second ledger transaction';

  -- T08: reusing an idempotency key with a different payload is rejected.
  BEGIN
    PERFORM *
    FROM public.commit_sandbox_intent(
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000100',
      'execution-transfer-0002',
      1,
      repeat('a', 64),
      '00000000-0000-0000-0000-000000000200',
      'idempotency-transfer-0001',
      repeat('d', 64),
      '00000000-0000-0000-0000-000000000302',
      '2026-12-26 12:02:00+00'
    );
    RAISE EXCEPTION 'T08 expected idempotency conflict';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'idempotency_key_conflict' THEN
      RAISE;
    END IF;
  END;

  SELECT count(*) INTO v_count FROM public.ledger_transactions;
  ASSERT v_count = 1, 'T08 conflict must not create a ledger transaction';
END;
$test$;

-- T06/T10: an expired intent fails and rolls back all work.
  INSERT INTO public.intents (
    id, session_id, customer_id, type, recipient_id, amount_minor, fee_minor,
    currency, quote_version, quote_digest, status, expires_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    'transfer',
    '00000000-0000-0000-0000-000000000020',
    100000,
    1000,
    'NGN',
    1,
    repeat('e', 64),
    'REVIEW_READY',
    '2026-12-26 11:59:00+00'
  );

  INSERT INTO public.approvals (
    id, session_id, intent_id, quote_version, quote_digest, actor_id, channel,
    review_challenge_hash, authenticated_at, expires_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000201',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000101',
    1,
    repeat('e', 64),
    '00000000-0000-0000-0000-000000000002',
    'web',
    repeat('f', 64),
    '2026-12-26 11:00:00+00',
    '2099-01-01 00:00:00+00'
  );

DO $expired$
DECLARE
  v_message text;
  v_count integer;
BEGIN
  BEGIN
    PERFORM *
    FROM public.commit_sandbox_intent(
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000101',
      'execution-expired-0001',
      1,
      repeat('e', 64),
      '00000000-0000-0000-0000-000000000201',
      'idempotency-expired-0001',
      repeat('1', 64),
      '00000000-0000-0000-0000-000000000303',
      '2026-12-26 12:00:00+00'
    );
    RAISE EXCEPTION 'T06 expected expiry failure';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'intent_expired' THEN
      RAISE;
    END IF;
  END;

  SELECT status INTO v_message FROM public.intents
  WHERE id = '00000000-0000-0000-0000-000000000101';
  ASSERT v_message = 'REVIEW_READY', 'T06 expiry failure must roll back status update';
  SELECT count(*) INTO v_count FROM public.idempotency_keys
  WHERE idempotency_key = 'idempotency-expired-0001';
  ASSERT v_count = 0, 'T10 expiry failure must roll back idempotency insert';
END;
$expired$;

-- T03/T04: a cash-out request with an altered amount is rejected.
  INSERT INTO public.intents (
    id, session_id, customer_id, type, agent_id, amount_minor, fee_minor,
    currency, quote_version, quote_digest, status, expires_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000102',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    'cashout',
    '00000000-0000-0000-0000-000000000003',
    500000,
    10000,
    'NGN',
    1,
    repeat('g', 64),
    'REVIEW_READY',
    '2099-01-01 00:00:00+00'
  );

INSERT INTO public.agent_requests (
  id, session_id, intent_id, agent_id, amount_minor, fee_minor, currency,
  status, mismatch_reason, submitted_at
) VALUES (
  '00000000-0000-0000-0000-000000000400',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000102',
  '00000000-0000-0000-0000-000000000003',
  1000000,
  10000,
  'NGN',
  'REJECTED',
  'amount_mismatch',
  '2026-12-26 11:00:00+00'
);

INSERT INTO public.approvals (
  id, session_id, intent_id, quote_version, quote_digest, actor_id, channel,
  review_challenge_hash, authenticated_at, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000202',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000102',
  1,
  repeat('g', 64),
  '00000000-0000-0000-0000-000000000002',
  'web',
  repeat('h', 64),
  '2026-12-26 11:00:00+00',
  '2099-01-01 00:00:00+00'
);

DO $cashout_mismatch$
DECLARE
  v_message text;
  v_count integer;
BEGIN
  BEGIN
    PERFORM *
    FROM public.commit_sandbox_intent(
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000102',
      'execution-cashout-0001',
      1,
      repeat('g', 64),
      '00000000-0000-0000-0000-000000000202',
      'idempotency-cashout-0001',
      repeat('i', 64),
      '00000000-0000-0000-0000-000000000304',
      '2026-12-26 12:00:00+00'
    );
    RAISE EXCEPTION 'T03 expected cash-out mismatch';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'agent_request_mismatch' THEN
      RAISE;
    END IF;
  END;

  SELECT count(*) INTO v_count FROM public.ledger_transactions;
  ASSERT v_count = 1, 'T03 mismatch must not create a ledger transaction';
END;
$cashout_mismatch$;

-- T02: the exact corrected cash-out request can commit.
INSERT INTO public.agent_requests (
  id, session_id, intent_id, agent_id, amount_minor, fee_minor, currency,
  status, mismatch_reason, submitted_at
) VALUES (
  '00000000-0000-0000-0000-000000000401',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000102',
  '00000000-0000-0000-0000-000000000003',
  500000,
  10000,
  'NGN',
  'MATCHED',
  NULL,
  '2026-12-26 11:01:00+00'
);

DO $cashout_success$
DECLARE
  v_receipt record;
  v_value bigint;
  v_count integer;
BEGIN
  SELECT * INTO v_receipt
  FROM public.commit_sandbox_intent(
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000102',
    'execution-cashout-0002',
    1,
    repeat('g', 64),
    '00000000-0000-0000-0000-000000000202',
    'idempotency-cashout-0002',
    repeat('j', 64),
    '00000000-0000-0000-0000-000000000305',
    '2026-12-26 12:02:00+00'
  );

  ASSERT v_receipt.status = 'COMMITTED', 'T02 corrected cash-out must commit';
  ASSERT v_receipt.total_minor = 510000, 'T02 total must be 510000 kobo';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000010';
  ASSERT v_value = 3739000, 'customer balance after T02 is incorrect';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000012';
  ASSERT v_value = 500000, 'agent balance after T02 is incorrect';

  SELECT balance_minor INTO v_value FROM public.accounts
  WHERE id = '00000000-0000-0000-0000-000000000013';
  ASSERT v_value = 11000, 'fee balance after T02 is incorrect';

  SELECT COALESCE(sum(signed_minor), 0), count(*)
  INTO v_value, v_count
  FROM public.ledger_entries
  WHERE ledger_transaction_id = '00000000-0000-0000-0000-000000000305';
  ASSERT v_value = 0, 'T02 ledger must balance';
  ASSERT v_count = 3, 'T02 must have debit, credit, and fee entries';
END;
$cashout_success$;

-- T09: insufficient funds rejects without changing balances or creating rows.
INSERT INTO public.intents (
  id, session_id, customer_id, type, recipient_id, amount_minor, fee_minor,
  currency, quote_version, quote_digest, status, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000103',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  'transfer',
  '00000000-0000-0000-0000-000000000020',
  999999999,
  1000,
  'NGN',
  1,
  repeat('k', 64),
  'REVIEW_READY',
  '2099-01-01 00:00:00+00'
);

INSERT INTO public.approvals (
  id, session_id, intent_id, quote_version, quote_digest, actor_id, channel,
  review_challenge_hash, authenticated_at, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000203',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000103',
  1,
  repeat('k', 64),
  '00000000-0000-0000-0000-000000000002',
  'web',
  repeat('l', 64),
  '2026-12-26 11:00:00+00',
  '2099-01-01 00:00:00+00'
);

DO $insufficient$
DECLARE
  v_message text;
  v_count integer;
BEGIN
  BEGIN
    PERFORM *
    FROM public.commit_sandbox_intent(
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000103',
      'execution-insufficient-001',
      1,
      repeat('k', 64),
      '00000000-0000-0000-0000-000000000203',
      'idempotency-insufficient-001',
      repeat('m', 64),
      '00000000-0000-0000-0000-000000000306',
      '2026-12-26 12:03:00+00'
    );
    RAISE EXCEPTION 'T09 expected insufficient balance';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'insufficient_balance' THEN
      RAISE;
    END IF;
  END;

  SELECT count(*) INTO v_count FROM public.ledger_transactions;
  ASSERT v_count = 2, 'T09 must not create a third ledger transaction';
END;
$insufficient$;

SELECT 'B0 atomic ledger tests passed' AS result;
