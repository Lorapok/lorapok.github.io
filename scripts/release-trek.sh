#!/usr/bin/env bash
# release-trek — local check + ChemiCloud deploy hook chain (validate → plan → apply → smoke).
# Usage:
#   bash scripts/release-trek.sh check          # npm run validate (+ smoke if OFFICE_SMOKE=1)
#   bash scripts/release-trek.sh plan           # vault deploy plan only
#   bash scripts/release-trek.sh apply          # apply deploy (sets Cursor release marker for stop hook)
#   bash scripts/release-trek.sh full           # check then apply (no merge to main)
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG_PATH="${LORAPOK_DEBUG_LOG:-$ROOT/.cursor/debug-6e5cc2.log}"
SESSION="${LORAPOK_DEBUG_SESSION:-6e5cc2}"
MARKER="$ROOT/.cursor/.office-host-release-pending"

trek_log() {
  local hypothesis_id="$1" location="$2" message="$3" data="${4:-"{}"}"
  node -e "
const fs=require('fs');
const p=process.env.LOG_PATH;
const line=JSON.stringify({sessionId:process.env.SESSION,timestamp:Date.now(),hypothesisId:process.env.HID,location:process.env.LOC,message:process.env.MSG,data:JSON.parse(process.env.DATA||'{}'),runId:process.env.RUNID||'trek'});
fs.appendFileSync(p,line+'\n');
fetch(process.env.ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':process.env.SESSION},body:line}).catch(()=>{});
" 2>/dev/null \
    LOG_PATH="$LOG_PATH" SESSION="$SESSION" HID="$hypothesis_id" LOC="$location" MSG="$message" DATA="$data" \
    RUNID="${RUN_ID:-trek}" \
    ENDPOINT="${LORAPOK_DEBUG_ENDPOINT:-http://127.0.0.1:7313/ingest/b9f2d574-a007-4f7d-a28f-7d069797fa21}" \
    || true
}

RUN_ID="trek-$(date +%s)"
export RUN_ID OFFICE_SMOKE="${OFFICE_SMOKE:-1}"

CMD="${1:-check}"
SHA="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)"
BRANCH="$(git -C "$ROOT" branch --show-current 2>/dev/null || echo unknown)"
MAIN_SHA="$(git -C "$ROOT" rev-parse origin/main 2>/dev/null || echo unknown)"

trek_log "H3" "release-trek.sh:start" "release trek command" "{\"cmd\":\"$CMD\",\"sha\":\"$SHA\",\"branch\":\"$BRANCH\",\"mainSha\":\"$MAIN_SHA\"}"

run_check() {
  trek_log "H3" "release-trek.sh:check" "npm run validate starting" "{}"
  (cd "$ROOT" && npm run validate)
  trek_log "H3" "release-trek.sh:check" "validate finished ok" "{}"
}

run_plan() {
  bash "$ROOT/scripts/deploy-chemicloud-from-vault.sh" plan
}

run_apply() {
  mkdir -p "$(dirname "$MARKER")"
  printf '%s\n' "$SHA" >"$MARKER"
  trek_log "H2" "release-trek.sh:apply" "release pending marker set" "{\"marker\":\"office-host-release-pending\"}"
  trap 'rm -f "$MARKER"; trek_log "H2" "release-trek.sh:apply" "marker cleared on exit" "{}"' EXIT INT TERM
  bash "$ROOT/scripts/deploy-chemicloud-from-vault.sh" apply
  rm -f "$MARKER"
  trap - EXIT INT TERM
  trek_log "H2" "release-trek.sh:apply" "apply and smoke complete" "{}"
}

case "$CMD" in
  check) run_check ;;
  plan) run_plan ;;
  apply) run_apply ;;
  full)
    run_check
    run_apply
    ;;
  *)
    echo "usage: $0 {check|plan|apply|full}" >&2
    exit 2
    ;;
esac

trek_log "H5" "release-trek.sh:done" "release trek finished" "{\"cmd\":\"$CMD\"}"