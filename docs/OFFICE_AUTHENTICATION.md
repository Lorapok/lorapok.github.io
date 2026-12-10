# Lorapok Labs Office authentication

The private `/dev` Office uses Firebase Google authentication, Firebase TOTP multi-factor authentication, a locally encrypted trusted-device PIN, and Firestore-backed role access. Authentication and authorization remain separate: a successful Google sign-in does not grant Office access unless the corresponding user record is active, its role includes `view_office`, and Firebase has completed the authenticator challenge for the trusted browser.

## Authorized origins

The Firebase project currently permits the production Lorapok domains, GitHub Pages origins, `localhost`, and `127.0.0.1`. Both local hostnames are required because Firebase evaluates the browser hostname exactly; authorizing `localhost` does not authorize `127.0.0.1`.

### ChemiCloud host (`lorapok.tech`)

When `/api/auth/session` reports `mode: "chemicloud"`, the Office uses a **PHP session** for identity and TOTP, but still starts Google sign-in through **Firebase Auth** (popup, with redirect fallback). The browser build must include the usual `VITE_FIREBASE_*` variables.

In Google Cloud (**lorapok-labs**), the **Web client (auto created by Google Service)** must list:

- **Authorized JavaScript origins:** `https://lorapok.tech`, `https://lorapok-labs.firebaseapp.com`, and local dev hosts
- **Authorized redirect URIs:** `https://lorapok-labs.firebaseapp.com/__/auth/handler`, `https://lorapok.tech/__/auth/handler`

Firebase Authentication → Settings → **Authorized domains** must include `lorapok.tech` and `www.lorapok.tech`.

The API verifies Firebase ID tokens with `firebase_web_api_key` and `firebase_project_id` in gitignored `api/config.php` (see `api/config.example.php`).

Release smoke check: `bash scripts/office-host-smoke.sh`.

The protected Super Admin email is configured as `office_super_admin_email` in `api/config.php` (default `mdshuvo40@gmail.com`). On ChemiCloud, that identity is always stored as `super-admin` with `active` status when signing in or loading a session — not merely implied by email in the browser.

Local deploy: `bash scripts/deploy-chemicloud-local.sh`. Sync GitHub Actions deploy secrets from the vault: `bash scripts/sync-chemicloud-github-secrets.sh` (requires `ssh_private_key` or `deploy_ssh_key` in the `chemicloud` vault category for automated rsync deploys).

When local development uses a different hostname, add only that exact hostname through Firebase Authentication → Settings → Authorized domains. Do not add ports, URL schemes, paths, wildcard domains, or unrelated preview hosts.

## Configuration boundary

The browser build requires these deployment values:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_MEASUREMENT_ID`
- `VITE_OFFICE_OBSERVABILITY_URL` (GitHub Actions variable; the protected Cloudflare Worker URL)

Cloudflare credentials never belong in `VITE_*` variables. The Office observability gateway keeps its read-only `CLOUDFLARE_API_TOKEN` in a Cloudflare Worker secret and independently re-checks the signed-in user's active Firestore role before returning infrastructure data.

Production values remain GitHub deployment secrets. Local values remain in ignored environment files and must be sourced from the encrypted credential vault when synchronization is required. Never commit or display decrypted values.

## Verified flow

1. Open `/dev` on an authorized origin.
2. Choose **Sign in with Google**.
3. Select an invited identity with an explicit active Firestore role. The primary account must hold `super-admin`; an email address alone never grants authority.
4. On first use, scan the private QR code with a TOTP authenticator and confirm the rotating six-digit authenticator code.
5. Create a six-digit quick-unlock PIN for that trusted browser. The PIN-derived key encrypts a device marker locally with PBKDF2 and AES-GCM; neither the PIN nor marker is uploaded.
6. On later browser sessions, enter the device PIN. A new browser, forgotten PIN, explicit sign-out, or recovery path returns to Google and Firebase TOTP verification.
7. Five incorrect PIN attempts trigger a five-minute local lock; the authenticator recovery path remains available.
8. The Office reads the server-controlled `users/{uid}` record.
9. Only active identities with both the required permission and a Firebase-verified second factor enter the Office; pending and suspended identities receive explicit status screens.

TOTP secrets are generated and verified by Firebase Authentication with Identity Platform. The QR payload exists only in memory during enrollment and is never written to Firestore, local storage, analytics, or application logs. The device PIN does not replace Firebase MFA or create a server credential; it protects a still-valid, MFA-established browser identity between routine visits. The client translates common Firebase failures into safe, actionable messages and does not display raw provider error payloads.

## Firestore MFA enforcement

Private Office rules require a verified email, a nonempty Firebase
`sign_in_second_factor` claim, and the applicable active role. This applies to
administrators as well as teammates. Local PIN records, unlock leases, and
cross-tab messages cannot grant Firebase MFA status. Existing browser sessions
without that claim must complete Google and authenticator sign-in again.

Before MFA, a user can still provision/read their own basic profile, accept
their own invitation, and read their own trusted-device metadata to complete
onboarding. Private profile data, chat history, device registration, and Office
records remain protected. Public published content remains readable anonymously.

`test:rbac` reproduces the original single-factor access gap and covers denial,
valid MFA access, invalid claim values, and pre-enrollment onboarding. These are
emulator tests; authenticated manual browser acceptance is recorded separately.
See Firebase's [rules testing guidance](https://firebase.google.com/docs/firestore/security/get-started).

## Shared Office operations

Editorial planning, offers, feedback, mail drafts, team chat, meeting links, and tasks are stored in `office_modules`. Every panel uses a live Firestore subscription so authorized teammates see updates without refreshing.

- Super Admin, legacy owners, and administrators can manage every Office module.
- Editors can manage publishing and collaboration modules.
- Teammates can manage content, feedback, drafts, chat, meetings, and tasks, but cannot access commercial offers.
- Researchers and viewers cannot read or write collaboration records unless their role is expanded.
- Pending and suspended identities are rejected by Firestore rules.

Role and invitation changes are written to the immutable `rbac_audit` collection and displayed in the Access & Admin panel.

## Lorapok SSO for connected products

The Office is also the control plane for other Lorapok Labs products. **People & Access → Connected applications** registers each product's stable application ID and exact browser origins, then grants or revokes teammate access without copying credentials between projects.

The shared service has three deliberately separate layers:

1. Firebase Authentication with Identity Platform proves the Google identity and TOTP authenticator challenge.
2. The `lorapok-sso` Cloudflare Worker independently verifies the Firebase RS256 signature, issuer, audience, lifetime, verified email, and second-factor claim.
3. Firestore `sso_apps` and `sso_access` records decide whether that identity may enter a specific application. Super Admin, legacy owners, and administrators retain emergency access; other roles require an active per-app grant.

Connected web applications use [`@lorapok/sso`](../packages/lorapok-sso/README.md) and send their short-lived Firebase ID token only to the SSO gateway. The gateway returns a sanitized session profile, role permissions, and optional app scopes. It never returns tokens, TOTP secrets, private Firestore documents, or infrastructure credentials. Browser persistence remains origin-scoped; SSO means one authoritative identity and access system, not a cross-domain shared cookie. The Office device PIN is local to the Office origin and is never sent through the SSO gateway.

The Worker implementation and deployment notes are in [`workers/lorapok-sso`](../workers/lorapok-sso/README.md). Production clients should use `https://sso.lorapok.tech` once their exact origin has been registered in the Office.
