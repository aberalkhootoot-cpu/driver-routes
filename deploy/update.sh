#!/usr/bin/env bash
# تحديث السيرفر لآخر نسخة من GitHub (البيانات والصور مش بتتمسح).
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
sudo docker image prune -f >/dev/null
echo "Updated."
