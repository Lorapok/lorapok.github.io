#!/usr/bin/env bash
# Push ChemiCloud deploy coordinates from the machine vault into GitHub Actions secrets.
# Never prints secret values. Requires: gpg vault, gh auth, repo admin.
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
user = str(cf.get("username") or "").strip()
host = str(cf.get("server_ip") or cf.get("hostname") or "").strip()
if host.startswith("http"):
    host = host.split("://", 1)[1].split("/")[0]
path = str(cf.get("public_html_path") or cf.get("deploy_path") or (f"/home/{user}/public_html" if user else ""))
ssh_key = str(cf.get("ssh_private_key") or cf.get("deploy_ssh_key") or "")
ssh_target = str(cf.get("deploy_ssh") or (f"{user}@{host}" if user and host else ""))
if not ssh_target or not path:
    sys.exit(2)
out = {"CHEMICLOUD_SSH": ssh_target, "CHEMICLOUD_PATH": path}
if ssh_key:
    out["CHEMICLOUD_SSH_KEY"] = ssh_key
print(json.dumps(out))
PY
)"
if [[ -z "$json" ]]; then
  echo "Could not read ChemiCloud deploy fields from vault (username, server_ip, public_html_path)."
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

echo "GitHub secrets sync complete for $repo"