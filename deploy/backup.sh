#!/usr/bin/env bash
#
# Dumps the shop database. peptides-backup.timer runs this every night; to run it
# by hand:
#
#   systemctl start peptides-backup
#
# A dump holds customer names and addresses, so only root can read it and it is
# deleted after 30 days. To restore one, see "Backups" in docs/deploy.md.

set -euo pipefail
umask 077

DB_NAME=medusa_peptides
BACKUP_DIR=/srv/peptides/backups
KEEP_DAYS=30

file="${BACKUP_DIR}/${DB_NAME}-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "${file}.part"' EXIT

mkdir -p "${BACKUP_DIR}"
runuser -u postgres -- pg_dump --format=custom "${DB_NAME}" >"${file}.part"

# Reads the whole dump back, so that a file ending in .dump can be restored.
pg_restore --file=/dev/null "${file}.part"
mv "${file}.part" "${file}"

# Only reached after a good dump: a backup that keeps failing deletes nothing.
find "${BACKUP_DIR}" -maxdepth 1 -name "${DB_NAME}-*.dump" -mtime "+${KEEP_DAYS}" -delete

echo "Wrote ${file} ($(stat -c %s "${file}") bytes)"
