#!/usr/bin/env bash
# Non-secret release environment gate (GitHub vars/secret names + live smoke).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
errors=()

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { errors+=("missing-cmd-$1"); return 1; }
}

require_cmd gh

hosting="$(gh variable list --repo Lorapok/lorapok.github.io 2>/dev/null | awk -F'\t' '$1=="HOSTING"{print $2; exit}')"
if [[ "$hosting" == "chemicloud" ]]; then
  echo "ok HOSTING=chemicloud"
else
  errors+=("HOSTING")
  echo "fail HOSTING (expected chemicloud, got: ${hosting:-unset})" >&2
fi

for name in CHEMICLOUD_WHM_URL CHEMICLOUD_WHM_USER CHEMICLOUD_WHM_TOKEN CHEMICLOUD_CP_USER CHEMICLOUD_FTP_PASSWORD \
  VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_APP_ID; do
  if gh secret list --repo Lorapok/lorapok.github.io 2>/dev/null | grep -q "^${name}	"; then
    echo "ok secret $name"
  else
    errors+=("secret-$name")
    echo "fail secret $name" >&2
  fi
done

if [[ -f "$ROOT/api/config.php" ]]; then
  echo "ok local api/config.php"
else
  echo "warn local api/config.php missing (server copy may still be fine)"
fi

if [[ "${SKIP_SMOKE:-0}" != 1 ]]; then
  bash "$ROOT/scripts/office-host-smoke.sh"
fi

if ((${#errors[@]} > 0)); then
  echo "environment check failed: ${errors[*]}" >&2
  exit 1
fi

echo "environment check passed"