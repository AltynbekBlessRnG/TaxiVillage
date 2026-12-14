#!/usr/bin/env bash
# Pull the latest main and restart whatever changed. Database migrations run
# when the API starts.
set -euo pipefail
cd "$(dirname "$0")"

git -C ../.. fetch origin main
git -C ../.. checkout main
git -C ../.. pull --ff-only origin main

docker compose build
docker compose up -d
docker image prune -f >/dev/null

echo "Waiting for the API..."
for _ in $(seq 1 60); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q backend)")
  if [ "$status" = healthy ]; then
    echo "API is up."
    exit 0
  fi
  sleep 5
done
echo "API did not come up. Logs: docker compose logs --tail=100 backend"
exit 1
