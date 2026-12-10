#!/usr/bin/env bash
# Push ChemiCloud WHM deploy credentials from the machine vault into GitHub Actions.
# Follows the LoraHost pattern (WHM API — no SSH key required). Never prints values.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
repo="${GITHUB_REPO:-Lorapok/lorapok.github.io}"
vault_gpg="${CRED_VAULT_GPG:-/mnt/NewVolume/Personal_Projects/cred/credentials.json.gpg}"
pass_file="${CRED_VAULT_PASSPHRASE_FILE:-/mnt/NewVolume/Personal_Projects/cred/.cred-vault-passphrase}"

if ! command -v gh >/dev/null 2>&1; then
  echo "gh CLI is required."
  exit 1
fi

export VAULT_GPG="$vault_gpg" PASS_FILE="$pass_file"
json="$(python3 - <<'PY'
import json, os, subprocess, sys
vault_gpg = os.environ["VAULT_GPG"]
pass_file = os.environ["PASS_FILE"]
raw = subprocess.check_output([
    "gpg", "--batch", "--quiet", "--yes", "--pinentry-mode", "loopback",
    "--passphrase-file", pass_file, "-d", vault_gpg,
], stderr=subprocess.DEVNULL)
vault = json.loads(raw)
cf = vault.get("chemicloud") or {}
whm_url = str(cf.get("whm_url") or "").strip()
whm_user = str(cf.get("whm_username") or cf.get("username") or "").strip()
whm_token = str(cf.get("whm_api_token") or "").strip()
cp_user = str(cf.get("username") or "").strip()
if not whm_url or not whm_user or not whm_token or not cp_user:
    sys.exit(2)
server_ip = str(cf.get("server_ip") or "").strip()
ftp_password = str(cf.get("password") or "").strip()
out = {
    "CHEMICLOUD_WHM_URL": whm_url,
    "CHEMICLOUD_WHM_USER": whm_user,
    "CHEMICLOUD_WHM_TOKEN": whm_token,
    "CHEMICLOUD_CP_USER": cp_user,
}
if server_ip:
    out["CHEMICLOUD_SERVER_IP"] = server_ip
if ftp_password:
    out["CHEMICLOUD_FTP_PASSWORD"] = ftp_password
print(json.dumps(out))
PY
)"
if [[ -z "$json" ]]; then
  echo "Could not read chemicloud whm_url, whm_username, whm_api_token, and username from vault."
  exit 1
fi

while IFS= read -r name; do
  value="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1], ""), end="")' "$name" <<<"$json")"
  if [[ -z "$value" ]]; then
    echo "skip $name (empty in vault)"
    continue
  fi
  printf '%s' "$value" | gh secret set "$name" --repo "$repo"
  echo "set $name"
done < <(python3 -c 'import json,sys; print("\n".join(json.load(sys.stdin).keys()))' <<<"$json")

echo "GitHub WHM deploy secrets sync complete for $repo (SSH key not required)."