#!/usr/bin/env bash
# Dump the database and the uploaded photos into ./backups, keep 14 days.
# Copies on this server do not survive a dead disk: pull them to another
# machine with pull-backups.sh.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a

mkdir -p backups
stamp=$(date +%F)

docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "backups/db-$stamp.dump.tmp"
mv "backups/db-$stamp.dump.tmp" "backups/db-$stamp.dump"

docker run --rm -v zhetysugo_uploads:/uploads:ro -v "$PWD/backups:/backups" alpine \
  tar czf "/backups/uploads-$stamp.tgz" -C /uploads .

find backups -name 'db-*.dump' -mtime +14 -delete
find backups -name 'uploads-*.tgz' -mtime +14 -delete
echo "$(date) backup ok: $(du -sh "backups/db-$stamp.dump" | cut -f1)"
