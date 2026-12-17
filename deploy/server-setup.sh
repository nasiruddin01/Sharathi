#!/usr/bin/env bash
# Runs on the VM as root. Idempotent: installs what is missing, then activates a release.
# Usage: server-setup.sh <domain> <release-archive> <app-env-file>
set -euo pipefail

DOMAIN="$1"
ARCHIVE="$2"
APP_ENV="$3"
ROOT=/opt/sharathi
RELEASE="$ROOT/releases/$(date -u +%Y%m%d%H%M%S)"

if ! command -v node >/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v caddy >/dev/null || apt-get install -y caddy
id sharathi &>/dev/null || useradd --system --home-dir "$ROOT" --shell /usr/sbin/nologin sharathi

install -d -m 700 /etc/sharathi
install -m 600 "$APP_ENV" /etc/sharathi/app.env
rm -f "$APP_ENV"
cat > /etc/sharathi/deploy.env <<ENV
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
PUBLIC_BASE_URL=https://$DOMAIN
DATA_DIR=/var/lib/sharathi
ENV
chmod 600 /etc/sharathi/deploy.env

install -d "$RELEASE"
tar -xzf "$ARCHIVE" -C "$RELEASE" --no-same-owner --no-same-permissions
# Files can arrive private (0600) from the developer machine; the service user must read them.
chmod -R u=rwX,go=rX "$RELEASE"
rm -f "$ARCHIVE"
(cd "$RELEASE" && npm ci --workspace backend --omit=dev --no-audit --no-fund)

install -m 644 "$RELEASE/deploy/sharathi.service" /etc/systemd/system/sharathi.service
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode gzip
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:3000
}
CADDY

PREVIOUS="$(readlink -f "$ROOT/current" 2>/dev/null || true)"
[ -d "$PREVIOUS" ] || PREVIOUS=""
ln -sfn "$RELEASE" "$ROOT/current"
systemctl daemon-reload
systemctl enable --quiet sharathi caddy
systemctl restart sharathi
systemctl reload-or-restart caddy

healthy() {
  for _ in $(seq 1 20); do
    curl -fsS http://127.0.0.1:3000/healthz >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

if ! healthy; then
  journalctl -u sharathi -n 40 --no-pager
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    echo "New release is unhealthy. Rolling back to $PREVIOUS"
    ln -sfn "$PREVIOUS" "$ROOT/current"
    systemctl restart sharathi
  fi
  exit 1
fi

# Keep the three newest releases for quick rollbacks.
ls -1dt "$ROOT"/releases/* | tail -n +4 | xargs -r rm -rf
echo "Release $(basename "$RELEASE") is healthy."
