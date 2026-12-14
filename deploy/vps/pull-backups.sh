#!/usr/bin/env bash
# Run on your own computer: copies the server's backups into ~/zhetysugo-backups.
#   ./pull-backups.sh root@SERVER_IP
set -euo pipefail
host=${1:?usage: pull-backups.sh root@SERVER_IP}
mkdir -p ~/zhetysugo-backups
rsync -av "$host:/opt/zhetysugo/deploy/vps/backups/" ~/zhetysugo-backups/
