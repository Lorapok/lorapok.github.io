#!/usr/bin/env bash
# Live checks for ChemiCloud Office Google sign-in (public endpoints only).
set -euo pipefail

BASE="${OFFICE_SMOKE_BASE:-https://lorapok.tech}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG_PATH="${LORAPOK_DEBUG_LOG:-$ROOT/.cursor/debug-6e5cc2.log}"
SESSION="${LORAPOK_DEBUG_SESSION:-6e5cc2}"
mkdir -p "$(dirname "$LOG_PATH")"
errors=()

smoke_log() {
  local hypothesis_id="$1" location="$2" message="$3" data="${4:-"{}"}"
  if command -v jq >/dev/null 2>&1; then
    jq -nc \
      --arg sessionId "$SESSION" \
      --arg hypothesisId "$hypothesis_id" \
      --arg location "$location" \
      --arg message "$message" \
      --arg runId "${RUN_ID:-smoke}" \
      --arg dataRaw "$data" \
      '{sessionId:$sessionId,timestamp:(now*1000|floor),hypothesisId:$hypothesisId,location:$location,message:$message,data:($dataRaw|fromjson),runId:$runId}' \
      >>"$LOG_PATH"
  fi
}

check() {
  local name="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    echo "ok $name"
  else
    errors+=("$name")
    echo "fail $name" >&2
  fi
}

health_body="$(curl -fsSL "${BASE}/api/health" 2>/dev/null || true)"
if [[ "$health_body" == *'"mode":"chemicloud"'* ]]; then
  echo "ok api/health"
else
  errors+=("api/health")
  echo "fail api/health" >&2
fi

config_body="$(curl -fsSL "${BASE}/api/auth/google/config" 2>/dev/null || true)"
if [[ "$config_body" == *'"flow":"firebase"'* ]] && [[ "$config_body" == *'"ok":true'* ]]; then
  echo "ok api/auth/google/config"
else
  errors+=("api/auth/google/config")
  echo "fail api/auth/google/config" >&2
fi

check "office" curl -fsSL -o /dev/null "${BASE}/office/"

office_html="$(curl -fsSL "${BASE}/office/" 2>/dev/null || true)"
main_js="$(printf '%s' "$office_html" | grep -oE '/assets/index-[A-Za-z0-9_.-]+\.js' | head -1 || true)"
portal_css=""
portal_css_bytes=0
has_signin_shell=false
has_google_btn=false

if [[ -n "$main_js" ]]; then
  js_body="$(curl -fsSL "${BASE}${main_js}" 2>/dev/null || true)"
  portal_css="$(printf '%s' "$js_body" | grep -oE 'DevModePortal-[A-Za-z0-9_.-]+\.css' | head -1 || true)"
fi

if [[ -n "$portal_css" ]]; then
  css_body="$(curl -fsSL "${BASE}/assets/${portal_css}" 2>/dev/null || true)"
  portal_css_bytes="${#css_body}"
  [[ "$css_body" == *"dev-auth-signin-shell"* ]] && has_signin_shell=true
  [[ "$css_body" == *"dev-auth-google-btn"* ]] && has_google_btn=true
fi

smoke_log "H1" "office-host-smoke.sh:portal-css" "live Office stylesheet probe" \
  "$(jq -nc --arg mainJs "${main_js#/}" --arg portalCss "$portal_css" --argjson bytes "$portal_css_bytes" \
    --arg hasSigninShell "$has_signin_shell" --arg hasGoogleBtn "$has_google_btn" \
    '{mainJs:$mainJs,portalCss:$portalCss,bytes:$bytes,hasSigninShell:($hasSigninShell=="true"),hasGoogleBtn:($hasGoogleBtn=="true")}')"

if [[ "$has_signin_shell" != true || "$has_google_btn" != true ]]; then
  errors+=("office-signin-css")
  echo "fail office-signin-css (missing dev-auth-signin-shell or dev-auth-google-btn in ${portal_css:-unknown})" >&2
else
  echo "ok office-signin-css (${portal_css}, ${portal_css_bytes} bytes)"
fi

if ((${#errors[@]} > 0)); then
  smoke_log "H4" "office-host-smoke.sh:summary" "smoke failed" "$(jq -nc --arg errors "${errors[*]}" '{errors:$errors}')"
  echo "smoke failed: ${errors[*]}" >&2
  exit 1
fi

smoke_log "H4" "office-host-smoke.sh:summary" "smoke passed" "{}"
echo "smoke passed"