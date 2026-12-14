#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server. Run as root:
#   curl -fsSL https://raw.githubusercontent.com/AltynbekBlessRnG/TaxiVillage/main/deploy/vps/setup.sh | bash
set -euo pipefail

APP_DIR=/opt/zhetysugo
REPO=https://github.com/AltynbekBlessRnG/TaxiVillage.git

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y git ufw fail2ban unattended-upgrades docker.io docker-compose-v2 docker-buildx openssl
systemctl enable --now docker

# Security updates install on their own.
dpkg-reconfigure -f noninteractive unattended-upgrades

# Only SSH and the web are open.
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# A swap file keeps a 2 GB server from killing the build.
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

mkdir -p /opt/caddy-sites

if [ ! -d "$APP_DIR/.git" ]; then
  git clone "$REPO" "$APP_DIR"
fi

cd "$APP_DIR/deploy/vps"
if [ ! -f .env ]; then
  cp .env.example .env
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|" .env
  sed -i "s|^TELEGRAM_WEBHOOK_SECRET=.*|TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 24)|" .env
  chmod 600 .env
fi

# Nightly database and photo backup at 03:30 server time.
cat > /etc/cron.d/zhetysugo-backup <<CRON
30 3 * * * root $APP_DIR/deploy/vps/backup.sh >> /var/log/zhetysugo-backup.log 2>&1
CRON

echo
echo "Done. Next: fill in $APP_DIR/deploy/vps/.env, then run $APP_DIR/deploy/vps/deploy.sh"
