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

### Release trek (local check + hook chain)

Git CI runs `npm run lint`, `npm test`, and `npm run build` (see `.github/workflows/chemicloud.yml`). PRs run `npm run validate` (`.github/workflows/public-quality.yml`). To mirror both plus live smoke before you deploy:

```bash
npm run release:trek:check    # validate + OFFICE_SMOKE=1 (dist Office CSS + lorapok.tech smoke)
bash scripts/release-trek.sh plan
bash scripts/release-trek.sh apply   # sets `.cursor/.office-host-release-pending` for the Cursor stop hook
```

Or one shot after review: `npm run release:trek` (check + apply; requires `cred` and vault keys).

The Cursor **stop** hook (`.cursor/hooks/office-host-release-stop.mjs`) runs `office-host-smoke.sh` only while the pending marker exists — typically after `release-trek apply` or a failed deploy.

## GitHub Actions

When `HOSTING=chemicloud`, pushes to `main` run `.github/workflows/chemicloud.yml`.

Sync secrets from the vault (no values printed):

```bash
bash scripts/sync-chemicloud-github-secrets.sh
```

### Environment checklist

```bash
npm run release:env:check   # GitHub HOSTING + secret names + live smoke
```

ChemiCloud CI build must receive the same `VITE_FIREBASE_*` GitHub secrets as the legacy Pages workflow so Office Google sign-in is baked into `dist/`. Repository variable `HOSTING` must be `chemicloud`.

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