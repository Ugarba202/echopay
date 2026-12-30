#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?Set PGHOST to the local PostgreSQL socket or host}"
: "${PGUSER:?Set PGUSER to the local PostgreSQL user}"
: "${PGDATABASE:?Set PGDATABASE to the dedicated local test database}"
PGPORT="${PGPORT:-5432}"

case "$PGHOST" in
  localhost|127.0.0.1|/tmp/*) ;;
  *)
    echo "Refusing to run destructive B3 fixtures against a non-local host: $PGHOST" >&2
    exit 1
    ;;
esac

case "$PGDATABASE" in
  production|prod)
    echo "Refusing to run destructive B3 fixtures against database: $PGDATABASE" >&2
    exit 1
    ;;
esac

psql \
  -h "$PGHOST" \
  -p "$PGPORT" \
  -U "$PGUSER" \
  -d "$PGDATABASE" \
  -v ON_ERROR_STOP=1 \
  -f tests/integration/b3-transaction-engine.sql

echo "B3 PostgreSQL transaction engine tests passed."
