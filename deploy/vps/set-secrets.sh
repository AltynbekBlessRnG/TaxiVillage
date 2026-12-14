#!/usr/bin/env bash
# Asks for the keys that only a person can copy (from the Render dashboard,
# BotFather, Geoapify) and writes them into .env. Input is hidden; an empty
# answer keeps the current value.
set -euo pipefail
cd "$(dirname "$0")"

ask() {
  local name=$1 prompt=$2 value
  read -rsp "$prompt: " value; echo
  [ -z "$value" ] && return 0
  NAME="$name" VALUE="$value" awk -F= -v OFS== '
    $1 == ENVIRON["NAME"] { print ENVIRON["NAME"], ENVIRON["VALUE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"] }
  ' .env > .env.new && mv .env.new .env && chmod 600 .env
  echo "  $name saved"
}

ask TELEGRAM_BOT_TOKEN    "Telegram bot token (TELEGRAM_BOT_TOKEN)"
ask TELEGRAM_BOT_USERNAME "Telegram bot name without @ (TELEGRAM_BOT_USERNAME)"
ask GEOAPIFY_API_KEY      "Geoapify key (GEOAPIFY_API_KEY)"
ask APP_REVIEW_PASSWORD   "Store review password (APP_REVIEW_PASSWORD)"
echo "Done."
