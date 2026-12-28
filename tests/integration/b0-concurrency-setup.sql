-- Run after b0-atomic-ledger.sql on the same test database.
INSERT INTO public.intents (
  id, session_id, customer_id, type, recipient_id, amount_minor, fee_minor,
  currency, quote_version, quote_digest, status, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000104',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  'transfer',
  '00000000-0000-0000-0000-000000000020',
  100000,
  1000,
  'NGN',
  1,
  repeat('n', 64),
  'REVIEW_READY',
  '2099-01-01 00:00:00+00'
);

INSERT INTO public.approvals (
  id, session_id, intent_id, quote_version, quote_digest, actor_id, channel,
  review_challenge_hash, authenticated_at, expires_at
) VALUES (
  '00000000-0000-0000-0000-000000000204',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000104',
  1,
  repeat('n', 64),
  '00000000-0000-0000-0000-000000000002',
  'web',
  repeat('o', 64),
  '2026-12-26 11:00:00+00',
  '2099-01-01 00:00:00+00'
);
