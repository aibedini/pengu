#!/usr/bin/env bash
# Encrypted PostgreSQL backup. Destination MUST be off the application VPS.
#
# Required env:
#   DATABASE_URL        postgres://user:pass@host:5432/db
#   BACKUP_GPG_RECIPIENT  key id / email of the backup encryption key
#   BACKUP_DEST         e.g. s3://bucket/pengu (rclone remote: rclone:remote/path) or an scp target user@host:/path
# Optional:
#   BACKUP_KEEP_DAYS    local staging retention (default 7)
set -euo pipefail

TS=$(date -u +%Y%m%dT%H%M%SZ)
NAME="pengu-${TS}.sql.gz.gpg"
STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT

echo "[backup] dumping..."
pg_dump "$DATABASE_URL" --no-owner --no-privileges | gzip -9 > "$STAGING/$NAME.partial"

echo "[backup] encrypting for $BACKUP_GPG_RECIPIENT..."
gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" \
  --output "$STAGING/$NAME" "$STAGING/$NAME.partial"
rm "$STAGING/$NAME.partial"

echo "[backup] shipping offsite -> $BACKUP_DEST"
case "$BACKUP_DEST" in
  s3://*|rclone:*) rclone copy "$STAGING/$NAME" "${BACKUP_DEST#rclone:}" ;;
  *@*:*) scp "$STAGING/$NAME" "$BACKUP_DEST/" ;;
  *) cp "$STAGING/$NAME" "$BACKUP_DEST/" ;; # local path fallback (testing only — not a real offsite backup)
esac

echo "[backup] done: $NAME"
echo "[backup] REMINDER: a backup that has never been test-restored is not verified."
