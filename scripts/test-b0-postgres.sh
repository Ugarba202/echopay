#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?Set PGHOST to the local PostgreSQL socket or host}"
: "${PGUSER:?Set PGUSER to the local PostgreSQL user}"
: "${PGDATABASE:?Set PGDATABASE to the dedicated local test database}"
PGPORT="${PGPORT:-5432}"

case "$PGHOST" in
  localhost|127.0.0.1|/tmp/*) ;;
  *)
    echo "Refusing to run destructive B0 fixtures against a non-local host: $PGHOST" >&2
    exit 1
    ;;
esac

case "$PGDATABASE" in
  production|prod)
    echo "Refusing to run destructive B0 fixtures against database: $PGDATABASE" >&2
    exit 1
    ;;
esac

PSQL=(
  psql
  -h "$PGHOST"
  -p "$PGPORT"
  -U "$PGUSER"
  -d "$PGDATABASE"
  -v ON_ERROR_STOP=1
)

# The atomic test script resets only the dedicated database named by PGDATABASE.
"${PSQL[@]}" -f tests/integration/b0-atomic-ledger.sql
"${PSQL[@]}" -f tests/integration/b0-concurrency-setup.sql

TEMP_OUTPUT="$(mktemp -d)"
trap 'rm -rf "$TEMP_OUTPUT"' EXIT

set +e
"${PSQL[@]}" \
  -v execution_key=execution-concurrent-a \
  -v idempotency_key=idempotency-concurrent-a \
  -v request_hash=repeat_request_hash_concurrent_a_00000000000000000000000000000000 \
  -v ledger_id=00000000-0000-0000-0000-000000000307 \
  -c "BEGIN; SELECT id FROM public.intents WHERE id = '00000000-0000-0000-0000-000000000104' FOR UPDATE; SELECT pg_sleep(2);" \
  -f tests/integration/b0-concurrency-call.sql \
  -c "COMMIT;" >"$TEMP_OUTPUT/first.log" 2>&1 &
FIRST_PID=$!

sleep 0.2

"${PSQL[@]}" \
  -v execution_key=execution-concurrent-b \
  -v idempotency_key=idempotency-concurrent-b \
  -v request_hash=repeat_request_hash_concurrent_b_00000000000000000000000000000000 \
  -v ledger_id=00000000-0000-0000-0000-000000000308 \
  -f tests/integration/b0-concurrency-call.sql >"$TEMP_OUTPUT/second.log" 2>&1
SECOND_EXIT=$?

wait "$FIRST_PID"
FIRST_EXIT=$?
set -e

if [[ "$FIRST_EXIT" -ne 0 || "$SECOND_EXIT" -eq 0 ]]; then
  sed -n '1,200p' "$TEMP_OUTPUT/first.log"
  sed -n '1,200p' "$TEMP_OUTPUT/second.log"
  echo "Concurrent approval test did not produce exactly one successful commit."
  exit 1
fi

grep -q "intent_not_review_ready" "$TEMP_OUTPUT/second.log"

TRANSACTION_COUNT="$("${PSQL[@]}" -Atc "SELECT count(*) FROM public.ledger_transactions WHERE intent_id = '00000000-0000-0000-0000-000000000104';")"
LOSING_IDEMPOTENCY_COUNT="$("${PSQL[@]}" -Atc "SELECT count(*) FROM public.idempotency_keys WHERE idempotency_key = 'idempotency-concurrent-b';")"

[[ "$TRANSACTION_COUNT" == "1" ]]
[[ "$LOSING_IDEMPOTENCY_COUNT" == "0" ]]

echo "B0 PostgreSQL atomic, rollback, mismatch, replay, and concurrency tests passed."
