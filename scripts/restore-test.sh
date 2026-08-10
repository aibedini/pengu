#!/usr/bin/env bash
# Restore-test a backup into a THROWAWAY database. A backup that has never
# been restored in testing is not considered verified.
#
# Usage: scripts/restore-test.sh path/to/pengu-YYYYMMDDTHHMMSSZ.sql.gz.gpg
# Env:   DATABASE_URL must point at an empty scratch database (e.g. pengu_restore_test)
set -euo pipefail

BACKUP_FILE="${1:?usage: restore-test.sh <backup.sql.gz.gpg>}"
: "${DATABASE_URL:?set DATABASE_URL to a scratch database}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[restore] decrypting..."
gpg --batch --yes --decrypt --output "$TMP/dump.sql.gz" "$BACKUP_FILE"

echo "[restore] inflating..."
gunzip -c "$TMP/dump.sql.gz" > "$TMP/dump.sql"

echo "[restore] loading into scratch DB: $DATABASE_URL"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$TMP/dump.sql"

echo "[restore] sanity checks..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS users FROM users;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS ledger_entries FROM ledger_entries;"

echo "[restore] OK — backup is restorable. Drop the scratch DB when done."
