#!/usr/bin/env bash
# Local ChemiCloud deploy: prefer cred + rsync, otherwise vault-backed FTP upload.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

if [[ -z "${CHEMICLOUD_SSH:-}" || -z "${CHEMICLOUD_PATH:-}" ]]; then
  if command -v cred >/dev/null 2>&1; then
    CHEMICLOUD_SSH="$(cred get chemicloud deploy_ssh 2>/dev/null || cred get chemicloud ssh 2>/dev/null || true)"
    CHEMICLOUD_PATH="$(cred get chemicloud deploy_path 2>/dev/null || cred get chemicloud public_html_path 2>/dev/null || true)"
    export CHEMICLOUD_SSH CHEMICLOUD_PATH
  fi
fi

if [[ -n "${CHEMICLOUD_SSH:-}" && -n "${CHEMICLOUD_PATH:-}" ]]; then
  exec bash "$root/scripts/deploy-chemicloud.sh"
fi

echo "CHEMICLOUD_SSH not set — using vault-backed FTP upload (api/config.php on server is preserved)."
exec python3 "$root/scripts/deploy-chemicloud-ftp.py"