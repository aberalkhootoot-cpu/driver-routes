#!/usr/bin/env bash
# تثبيت driver-routes على سيرفر Ubuntu (مثلًا Oracle Cloud Always Free).
# الاستخدام:  bash deploy/install.sh your-name.duckdns.org
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN=${1:-}
if [ -z "$DOMAIN" ]; then
  read -rp "Domain (e.g. myorders.duckdns.org): " DOMAIN
fi
DOMAIN=${DOMAIN#https://}; DOMAIN=${DOMAIN#http://}; DOMAIN=${DOMAIN%%/*}
[ -n "$DOMAIN" ] || { echo "Domain is required"; exit 1; }

echo "==> Installing Docker"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y docker.io docker-compose-v2 || sudo apt-get install -y docker.io docker-compose-plugin
  sudo systemctl enable --now docker
fi

echo "==> Opening ports 80 and 443 in the server firewall"
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
done
sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p udp --dport 443 -j ACCEPT
if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save; fi

echo "==> Writing settings (.env)"
if [ ! -f .env ]; then
  KEY=$(openssl rand -hex 24)
  cat > .env <<ENV
ADMIN_API_KEY=$KEY
PORT=3000
ROUTING=osrm
COUNTRY_CODE=${COUNTRY_CODE:-20}
CURRENCY=${CURRENCY:-EGP}
TZ=${TZ_NAME:-Africa/Cairo}
ENV
  chmod 600 .env
fi
grep -q '^DOMAIN=' deploy/.env 2>/dev/null && sed -i "s|^DOMAIN=.*|DOMAIN=$DOMAIN|" deploy/.env || echo "DOMAIN=$DOMAIN" > deploy/.env
mkdir -p data uploads

echo "==> Building and starting"
sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build

echo
echo "Done. Wait about a minute for the HTTPS certificate, then open:"
echo "  Driver app : https://$DOMAIN"
echo "  Operations : https://$DOMAIN/admin"
echo "  Admin key  : $(grep '^ADMIN_API_KEY=' .env | cut -d= -f2)"
echo "Keep the admin key private. It is saved in $(pwd)/.env"
