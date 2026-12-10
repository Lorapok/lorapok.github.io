#!/usr/bin/env bash
# Upload the built site and PHP API to the ChemiCloud account.
# Credentials stay in the vault and in the host environment. This script does
# not print them, does not change Cloudflare DNS, and does not disable GitHub Pages.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
stage="$(mktemp -d)"
cleanup() { rm -rf "$stage"; }
trap cleanup EXIT

cd "$root"
if [[ -n "${CONTENT_API_URL:-}" ]]; then
  node scripts/snapshot-from-api.mjs
fi
npm run build
mkdir -p "$stage/public_html"
cp -a dist/. "$stage/public_html/"
mkdir -p "$stage/public_html/api"
cp -a api/. "$stage/public_html/api/"
rm -f "$stage/public_html/api/config.php"
rm -rf "$stage/public_html/api/var" "$stage/public_html/api/seed"

if [[ -z "${CHEMICLOUD_SSH:-}" || -z "${CHEMICLOUD_PATH:-}" ]]; then
  echo "Build is ready in a temporary folder. Set CHEMICLOUD_SSH (user@host) and CHEMICLOUD_PATH (account public_html) to upload."
  echo "Leave the GitHub repository variable HOSTING unset until /api/health answers on the origin."
  exit 0
fi

rsync -az --delete \
  --exclude config.php \
  --exclude var/ \
  --exclude seed/ \
  "$stage/public_html/" "${CHEMICLOUD_SSH}:${CHEMICLOUD_PATH}/"
echo "Uploaded dist and api. Confirm https://lorapok.tech/api/health before setting HOSTING=chemicloud."
