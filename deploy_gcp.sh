#!/usr/bin/env bash
# ==============================================================================
# Deploys Sharathi to one Google Cloud VM with automatic HTTPS.
# The first run creates a static IP and VM; later runs ship a new release.
#
#   ./deploy_gcp.sh
#   DOMAIN=inbox.example.com ./deploy_gcp.sh   # point the domain at the IP first
#
# Optional: PROJECT_ID, REGION, ZONE, MACHINE_TYPE, INSTANCE_NAME
# ==============================================================================
set -euo pipefail
cd "$(dirname "$0")"

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${REGION:-asia-south1}" # Mumbai. Use asia-southeast1 for Singapore.
ZONE="${ZONE:-${REGION}-a}"
MACHINE_TYPE="${MACHINE_TYPE:-e2-micro}"
INSTANCE_NAME="${INSTANCE_NAME:-social-chat-agent}"
IP_NAME="${INSTANCE_NAME}-ip"

if [ -z "$PROJECT_ID" ]; then
  echo "No Google Cloud project. Run: gcloud config set project YOUR_PROJECT_ID" >&2
  exit 1
fi
gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }
echo "Deploying to project $PROJECT_ID, zone $ZONE ($MACHINE_TYPE)"

echo "==> Testing and building"
npm run setup:env --workspace backend --silent
npm test --workspace backend --silent >/dev/null || { echo "Tests failed. Run: npm test" >&2; exit 1; }
npm run build --silent

echo "==> Preparing infrastructure"
ip_address() { gc compute addresses describe "$IP_NAME" --region "$REGION" --format="value(address)" 2>/dev/null; }
STATIC_IP="$(ip_address || true)"
if [ -z "$STATIC_IP" ]; then
  gc compute addresses create "$IP_NAME" --region "$REGION"
  STATIC_IP="$(ip_address)"
fi

# sslip.io resolves 1-2-3-4.sslip.io to 1.2.3.4, which is enough for a real HTTPS certificate.
DOMAIN="${DOMAIN:-${STATIC_IP//./-}.sslip.io}"

if ! gc compute instances describe "$INSTANCE_NAME" --zone "$ZONE" >/dev/null 2>&1; then
  gc compute instances create "$INSTANCE_NAME" \
    --zone "$ZONE" \
    --machine-type "$MACHINE_TYPE" \
    --image-family debian-12 \
    --image-project debian-cloud \
    --boot-disk-size 10GB \
    --address "$STATIC_IP" \
    --tags http-server,https-server \
    --no-service-account \
    --no-scopes
fi

ensure_firewall() { # name, port, tag
  gc compute firewall-rules describe "$1" >/dev/null 2>&1 ||
    gc compute firewall-rules create "$1" --allow "tcp:$2" --target-tags "$3"
}
ensure_firewall default-allow-http 80 http-server
ensure_firewall default-allow-https 443 https-server

echo "==> Waiting for SSH"
for attempt in $(seq 1 20); do
  gc compute ssh "$INSTANCE_NAME" --zone "$ZONE" --command true >/dev/null 2>&1 && break
  [ "$attempt" = 20 ] && { echo "SSH is not reachable." >&2; exit 1; }
  sleep 5
done

echo "==> Uploading release"
STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT
# The archive never contains backend/.env; settings travel separately.
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$STAGING/release.tar.gz" \
  package.json package-lock.json deploy \
  backend/package.json backend/src backend/scripts \
  frontend/package.json frontend/dist
install -m 600 backend/.env "$STAGING/app.env"

REMOTE="$(gc compute ssh "$INSTANCE_NAME" --zone "$ZONE" --command 'mktemp -d' | tr -d '\r')"
gc compute scp "$STAGING/release.tar.gz" "$STAGING/app.env" deploy/server-setup.sh \
  "$INSTANCE_NAME:$REMOTE/" --zone "$ZONE"

echo "==> Activating release"
gc compute ssh "$INSTANCE_NAME" --zone "$ZONE" --command \
  "sudo bash $REMOTE/server-setup.sh '$DOMAIN' $REMOTE/release.tar.gz $REMOTE/app.env && rm -rf $REMOTE"

echo "==> Checking https://$DOMAIN"
for _ in $(seq 1 30); do
  if curl -fsS "https://$DOMAIN/healthz" >/dev/null 2>&1; then
    echo "Live: https://$DOMAIN"
    echo "Super admin: sign in as SUPER_ADMIN_EMAIL (default admin) with ADMIN_PASSWORD from backend/.env"
    exit 0
  fi
  sleep 4
done
echo "The app is running, but https://$DOMAIN is not reachable yet. Check DNS and: journalctl -u caddy" >&2
exit 1
