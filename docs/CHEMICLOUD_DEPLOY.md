# ChemiCloud deployment (LoraHost-aligned)

Production releases for **lorapok.tech** use the same transport model as **LoraHost** (`Personal_Projects/LoraHost` → `docs/CPANEL_CLI_DEPLOYMENT.md`): **WHM/cPanel API** from the command line with secrets from the encrypted vault via `cred`. SSH keys are not required.

## Local release

From a reviewed `main` checkout:

```bash
bash scripts/deploy-chemicloud-from-vault.sh plan
bash scripts/deploy-chemicloud-from-vault.sh apply
```

Shortcut:

```bash
bash scripts/deploy-chemicloud-local.sh
```

Mechanics:

- **PHP API** — uploaded file-by-file through WHM `Fileman` (`scripts/deploy-chemicloud-whm.sh`). Server `api/config.php` is never overwritten.
- **Static `dist/`** — zipped locally, uploaded by **FTP**, extracted on the origin via a one-shot PHP extractor (large asset tree; same approach as prior manual releases).

Post-deploy checks: `bash scripts/office-host-smoke.sh` and `curl -fsS https://lorapok.tech/api/health`.

## GitHub Actions

When `HOSTING=chemicloud`, pushes to `main` run `.github/workflows/chemicloud.yml`.

Sync secrets from the vault (no values printed):

```bash
bash scripts/sync-chemicloud-github-secrets.sh
```

Required secrets:

| Secret | Vault source |
|--------|----------------|
| `CHEMICLOUD_WHM_URL` | `chemicloud/whm_url` |
| `CHEMICLOUD_WHM_USER` | `chemicloud/whm_username` (reseller; not the cPanel login) |
| `CHEMICLOUD_WHM_TOKEN` | `chemicloud/whm_api_token` |
| `CHEMICLOUD_CP_USER` | `chemicloud/username` |
| `CHEMICLOUD_SERVER_IP` | `chemicloud/server_ip` |
| `CHEMICLOUD_FTP_PASSWORD` | `chemicloud/password` (FTP dist zip only) |

Legacy `CHEMICLOUD_SSH*` secrets are optional fallbacks only; prefer WHM.

## Security

- Unlock the vault only through `cred` in your TTY. Never commit passphrases, `api/config.php`, or decrypted tokens.
- WHM upload steps log file names and API status only — never secret values.