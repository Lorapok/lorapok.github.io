#!/usr/bin/env bash
# Local ChemiCloud deploy — LoraHost-style vault wrapper (WHM API + FTP dist).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec bash "$ROOT/scripts/deploy-chemicloud-from-vault.sh" apply