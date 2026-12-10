#!/usr/bin/env bash
# Review and deploy lorapok.tech to ChemiCloud through WHM/cPanel (LoraHost-style).
#
#   bash scripts/deploy-chemicloud-from-vault.sh plan
#   bash scripts/deploy-chemicloud-from-vault.sh apply
#
set -euo pipefail
umask 077

ACTION="${1:-plan}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUBLIC_HEALTH_URL="${PUBLIC_HEALTH_URL:-https://lorapok.tech/api/health}"

case "$ACTION" in
  plan|apply) ;;
  *) echo "usage: $0 [plan|apply]" >&2; exit 2 ;;
esac

command -v git >/dev/null || { echo "missing: git" >&2; exit 1; }

cd "$ROOT"
SOURCE_SHA="$(git rev-parse HEAD)"
SOURCE_BRANCH="$(git branch --show-current)"
DIST_FILES="$(find dist -type f 2>/dev/null | wc -l | tr -d ' ' || echo 0)"
API_FILES="$(find api -type f ! -path 'api/var/*' ! -path 'api/seed/*' ! -name 'config.php' 2>/dev/null | wc -l | tr -d ' ')"

echo "Lorapok Labs ChemiCloud release plan"
echo "  source commit: ${SOURCE_SHA}"
echo "  source branch: ${SOURCE_BRANCH}"
echo "  transport: WHM Fileman (API) + FTP zip extract (dist)"
echo "  api/config.php: never overwritten remotely"
echo "  secret source: encrypted vault via cred"

if [[ "$ACTION" = "plan" ]]; then
  echo "  dist files (local): ${DIST_FILES}"
  echo "  api files (local): ${API_FILES}"
  echo "Plan complete. Run '$0 apply' from exact origin/main after review."
  exit 0
fi

command -v cred >/dev/null || {
  echo "cred is not installed; install the secure-cred-vault CLI first." >&2
  exit 1
}

git fetch --quiet origin main || true
MAIN_SHA="$(git rev-parse origin/main 2>/dev/null || git rev-parse HEAD)"
if [[ "$SOURCE_SHA" != "$MAIN_SHA" ]]; then
  echo "warning: HEAD (${SOURCE_SHA}) is not origin/main (${MAIN_SHA}); continuing local apply." >&2
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lorapok-chemicloud.XXXXXX")"
DEPLOY_ENV_FILE="${TMP_DIR}/deploy.env"
cleanup() {
  unset VAULT_EXPORTS whm_url whm_username whm_api_token username WHM_URL WHM_USER WHM_TOKEN
  if command -v shred >/dev/null 2>&1; then
    find "$TMP_DIR" -type f -exec shred -u {} + 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

VAULT_EXPORTS="$(cred env chemicloud)"
eval "$VAULT_EXPORTS"
unset VAULT_EXPORTS

WHM_URL="${whm_url:-${WHM_URL:-}}"
WHM_USER="${whm_username:-${WHM_USER:-}}"
WHM_TOKEN="${whm_api_token:-${WHM_TOKEN:-}}"
CP_USER="${username:-${CP_USER:-}}"
FTP_PASSWORD="${password:-${FTP_PASSWORD:-}}"
SERVER_IP="${server_ip:-${SERVER_IP:-}}"
: "${WHM_URL:?vault key chemicloud/whm_url is required}"
: "${WHM_USER:?vault key chemicloud/whm_username is required}"
: "${WHM_TOKEN:?vault key chemicloud/whm_api_token is required}"
: "${CP_USER:?vault key chemicloud/username is required}"
: "${FTP_PASSWORD:?vault key chemicloud/password is required for FTP dist upload}"

{
  printf 'CHEMICLOUD_WHM_URL=%q\n' "$WHM_URL"
  printf 'CHEMICLOUD_WHM_USER=%q\n' "$WHM_USER"
  printf 'CHEMICLOUD_WHM_TOKEN=%q\n' "$WHM_TOKEN"
  printf 'CHEMICLOUD_CP_USER=%q\n' "$CP_USER"
  printf 'CHEMICLOUD_FTP_PASSWORD=%q\n' "$FTP_PASSWORD"
  printf 'CHEMICLOUD_SERVER_IP=%q\n' "$SERVER_IP"
  printf 'PUBLIC_HEALTH_URL=%q\n' "$PUBLIC_HEALTH_URL"
} > "$DEPLOY_ENV_FILE"
chmod 600 "$DEPLOY_ENV_FILE"

MARKER="$ROOT/.cursor/.office-host-release-pending"
mkdir -p "$(dirname "$MARKER")"
printf '%s\n' "$SOURCE_SHA" >"$MARKER"

echo "Applying release through WHM/cPanel..."
if DEPLOY_ENV="$DEPLOY_ENV_FILE" bash "$ROOT/scripts/deploy-chemicloud-whm.sh"; then
  rm -f "$MARKER"
else
  echo "Deploy failed; Cursor stop hook will keep smoke checks active until release passes." >&2
  exit 1
fi

echo "Release complete: ${SOURCE_SHA}"