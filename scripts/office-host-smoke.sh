#!/usr/bin/env bash
# Live checks for ChemiCloud Office Google sign-in (public endpoints only).
set -euo pipefail

BASE="${OFFICE_SMOKE_BASE:-https://lorapok.tech}"
errors=()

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

if ((${#errors[@]} > 0)); then
  echo "smoke failed: ${errors[*]}" >&2
  exit 1
fi

echo "smoke passed"