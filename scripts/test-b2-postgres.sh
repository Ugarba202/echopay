#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?Set PGHOST to the local PostgreSQL host}"
: "${PGUSER:?Set PGUSER to the local PostgreSQL user}"
: "${PGDATABASE:?Set PGDATABASE to the dedicated local test database}"
: "${ECHOPAY_B2_APP_USER:?Set ECHOPAY_B2_APP_USER to a non-bypass local runtime role}"
: "${ECHOPAY_B2_APP_PASSWORD:?Set ECHOPAY_B2_APP_PASSWORD to the local role test password}"
PGPORT="${PGPORT:-5432}"
APP_USER="$ECHOPAY_B2_APP_USER"
APP_PASSWORD="$ECHOPAY_B2_APP_PASSWORD"

case "$PGHOST" in
  localhost|127.0.0.1|/tmp/*) ;;
  *)
    echo "Refusing to run destructive B2 fixtures against a non-local host: $PGHOST" >&2
    exit 1
    ;;
esac

case "$PGDATABASE" in
  production|prod)
    echo "Refusing to run destructive B2 fixtures against database: $PGDATABASE" >&2
    exit 1
    ;;
esac

PSQL_ADMIN=(
  psql
  -h "$PGHOST" \
  -p "$PGPORT" \
  -U "$PGUSER" \
  -d "$PGDATABASE" \
  -v ON_ERROR_STOP=1
)

PSQL_APP=(
  env "PGPASSWORD=$APP_PASSWORD" psql
  -h "$PGHOST" \
  -p "$PGPORT" \
  -U "$APP_USER" \
  -d "$PGDATABASE" \
  -v ON_ERROR_STOP=1
)

cleanup() {
  set +e
  "${PSQL_ADMIN[@]}" -c "TRUNCATE TABLE public.demo_pairing_tokens, public.demo_actor_tokens, public.demo_sessions, public.actors, public.accounts, public.recipients, public.intents, public.agent_requests, public.approvals, public.ledger_transactions, public.ledger_entries, public.idempotency_keys, public.audit_events RESTART IDENTITY CASCADE;" >/dev/null 2>&1
}

trap cleanup EXIT

"${PSQL_ADMIN[@]}" -f tests/integration/b2-session-fixture-setup.sql
"${PSQL_APP[@]}" -f tests/integration/b2-session-isolation.sql

trap - EXIT
cleanup

echo "B2 PostgreSQL session, seed, RLS, role, and quota tests passed."
