# Lorapok E2EE Mailbox Worker (`lorapok-mailbox`)

Cloudflare Worker providing:
- **Super-Admin Mailbox Provisioning** (`mdshuvo40@gmail.com` + `super-admin` Firestore role required)
- **Zero-Knowledge E2EE Inbound Storage** (`email()` handler encrypts incoming MIME messages in-memory with the recipient's ECDH P-256 public key + AES-256-GCM before persisting to D1)
- **Optional External Forwarding** (`forwardTo` per mailbox; leave empty for E2EE-only storage)
- **Outbound Mail** via Resend (`RESEND_API_KEY`)
- **Web Push Wakeup Notifications** (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`)
- **Per-Mailbox Profile Pictures** (`GET /api/avatar/:address`)

## Setup

```bash
cd workers/lorapok-mailbox
npx wrangler d1 create lorapok-mailbox-db
# Update database_id in wrangler.jsonc
npx wrangler d1 execute lorapok-mailbox-db --remote --file=./schema.sql
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put CLOUDFLARE_API_TOKEN
npx wrangler deploy
```
