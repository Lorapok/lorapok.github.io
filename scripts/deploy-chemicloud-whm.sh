#!/usr/bin/env bash
# Deploy lorapok.tech static dist + PHP API through WHM/cPanel API (LoraHost pattern).
# Large dist assets use FTP + on-origin ZipArchive extract; API uses Fileman uploads.
# Never overwrites api/config.php on the server.
#
#   DEPLOY_ENV=/path/to/deploy.env bash scripts/deploy-chemicloud-whm.sh [--skip-build]
#
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKIP_BUILD=false
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=true ;;
  esac
done

if [[ -n "${DEPLOY_ENV:-}" && -f "$DEPLOY_ENV" ]]; then
  set -a
  # shellcheck disable=SC1090
  . "$DEPLOY_ENV"
  set +a
fi

WHM_URL="${CHEMICLOUD_WHM_URL:-${WHM_URL:-${WHM_SERVER_URL:-}}}"
WHM_USER="${CHEMICLOUD_WHM_USER:-${WHM_USER:-${WHM_USERNAME:-}}}"
WHM_TOKEN="${CHEMICLOUD_WHM_TOKEN:-${WHM_TOKEN:-${WHM_API_TOKEN:-}}}"
CP_USER="${CHEMICLOUD_CP_USER:-${CP_USER:-}}"
export CHEMICLOUD_WHM_URL="$WHM_URL" CHEMICLOUD_WHM_USER="$WHM_USER" CHEMICLOUD_WHM_TOKEN="$WHM_TOKEN" CHEMICLOUD_CP_USER="$CP_USER"
export CHEMICLOUD_FTP_PASSWORD="${CHEMICLOUD_FTP_PASSWORD:-}"
export CHEMICLOUD_SERVER_IP="${CHEMICLOUD_SERVER_IP:-}"

if command -v cred >/dev/null 2>&1; then
  [[ -z "$WHM_URL" ]] && WHM_URL="$(cred get chemicloud whm_url 2>/dev/null || true)"
  [[ -z "$WHM_USER" ]] && WHM_USER="$(cred get chemicloud whm_username 2>/dev/null || cred get chemicloud username 2>/dev/null || true)"
  [[ -z "$WHM_TOKEN" ]] && WHM_TOKEN="$(cred get chemicloud whm_api_token 2>/dev/null || true)"
  [[ -z "$CP_USER" ]] && CP_USER="$(cred get chemicloud username 2>/dev/null || true)"
fi

: "${WHM_URL:?set CHEMICLOUD_WHM_URL or WHM_URL (vault chemicloud/whm_url)}"
: "${WHM_USER:?set CHEMICLOUD_WHM_USER or WHM_USER (vault chemicloud/whm_username)}"
: "${WHM_TOKEN:?set CHEMICLOUD_WHM_TOKEN or WHM_TOKEN (vault chemicloud/whm_api_token)}"
: "${CP_USER:?set CHEMICLOUD_CP_USER or CP_USER (vault chemicloud/username)}"

command -v curl >/dev/null || { echo "missing: curl" >&2; exit 1; }
command -v jq >/dev/null || { echo "missing: jq" >&2; exit 1; }

W="${WHM_URL%/}"
AUTH="Authorization: whm ${WHM_USER}:${WHM_TOKEN}"
HOME_DIR="/home/${CP_USER}"
PUBLIC_HTML="${CHEMICLOUD_PUBLIC_HTML:-public_html}"
HEALTH_URL="${PUBLIC_HEALTH_URL:-https://lorapok.tech/api/health}"

uapi() {
  local mod="$1" fn="$2"
  shift 2
  local args=(--data-urlencode "api.version=1" --data-urlencode "cpanel.user=${CP_USER}" --data-urlencode "cpanel.module=${mod}" --data-urlencode "cpanel.function=${fn}")
  for kv in "$@"; do args+=(--data-urlencode "$kv"); done
  curl -s -m 90 -H "$AUTH" "$W/json-api/uapi_cpanel" "${args[@]}"
}

api2() {
  local mod="$1" fn="$2"
  shift 2
  local args=(--data-urlencode "cpanel_jsonapi_user=${CP_USER}" --data-urlencode "cpanel_jsonapi_apiversion=2" --data-urlencode "cpanel_jsonapi_module=${mod}" --data-urlencode "cpanel_jsonapi_func=${fn}")
  for kv in "$@"; do args+=(--data-urlencode "$kv"); done
  curl -s -m 90 -H "$AUTH" "$W/json-api/cpanel" "${args[@]}"
}

ok_uapi() { jq -e '.data.uapi.status == 1' >/dev/null 2>&1; }

mkdir_remote() {
  local parent name
  parent="$(dirname "$1")"
  name="$(basename "$1")"
  [[ "$parent" == "." ]] && return 0
  api2 Fileman mkdir "path=${HOME_DIR}/${parent}" "name=${name}" "permissions=0755" >/dev/null 2>&1 || true
}

put_file() {
  local local_path="$1" remote_dir_rel="$2" remote_name="$3"
  local res attempt
  for attempt in 1 2 3; do
    res="$(uapi Fileman save_file_content "dir=${HOME_DIR}/${remote_dir_rel}" "file=${remote_name}" "content@${local_path}" "from_charset=UTF-8" "to_charset=UTF-8" || true)"
    if printf '%s' "$res" | ok_uapi; then
      return 0
    fi
    echo "  retrying ${remote_dir_rel}/${remote_name} (attempt ${attempt})..." >&2
    sleep 2
  done
  echo "  failed ${remote_dir_rel}/${remote_name}" >&2
  return 1
}

cd "$ROOT"
if [[ -n "${CONTENT_API_URL:-}" ]]; then
  node scripts/snapshot-from-api.mjs
fi
if ! $SKIP_BUILD; then
  npm run build
fi

echo "== ChemiCloud API (WHM Fileman; preserves api/config.php on server)"
while IFS= read -r dir; do
  rel="${dir#api/}"
  mkdir_remote "${PUBLIC_HTML}/api/${rel}"
done < <(find api -type d | sort)
api_count=0
while IFS= read -r file; do
  rel="${file#api/}"
  base="$(basename "$rel")"
  case "$base" in
    config.php) continue ;;
  esac
  case "$rel" in
    var/*|seed/*) continue ;;
  esac
  remote_dir="${PUBLIC_HTML}/api/$(dirname "$rel")"
  if [[ "$(dirname "$rel")" == "." ]]; then
    remote_dir="${PUBLIC_HTML}/api"
  fi
  mkdir_remote "$remote_dir"
  put_file "$file" "$remote_dir" "$base"
  api_count=$((api_count + 1))
done < <(find api -type f | sort)
echo "  uploaded ${api_count} API files"

echo "== static dist (FTP zip + origin extract)"
python3 "$ROOT/scripts/deploy-chemicloud-ftp.py" --dist-only --skip-build

echo "== verify origin"
curl --fail --silent --show-error --max-time 30 "$HEALTH_URL" | jq -e '.ok == true and .mode == "chemicloud"' >/dev/null
bash "$ROOT/scripts/office-host-smoke.sh"
echo "ChemiCloud WHM deploy complete."