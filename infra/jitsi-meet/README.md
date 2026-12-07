# Self-Hosted Jitsi Meet for Lorapok Labs Office (`meet.lorapok.tech`)

Implements the full **Jitsi Handbook** architecture (`Prosody` XMPP + JWT, `Jicofo` focus, `JVB` Selective Forwarding Unit, `Web` frontend, and optional `Jibri` recording/livestreaming) within a **~2.8 GB** image footprint (under your 5 GB host allocation).

## Quick Deploy on Host
```bash
cd infra/jitsi-meet
cp .env.example .env
# Edit .env: set DOCKER_HOST_ADDRESS, JWT_APP_SECRET, and component secrets
docker compose up -d
# Optional: enable Jibri recording & RTMP livestreaming
docker compose --profile recording up -d
```

## Reverse Proxy / Cloudflare Tunnel
Point `meet.lorapok.tech` to `https://127.0.0.1:8443` (or `http://127.0.0.1:8080`) and allow UDP port `10000` on the host firewall for WebRTC media.

## Office Integration
In **Lorapok Office → Meetings**, set the Jitsi Host Domain to `meet.lorapok.tech` (or `meet.jit.si` for fallback). The in-app `JitsiMeetingRoom` loads `https://<domain>/external_api.js` and exposes Lobby, Password lock, Tile View, Screen Share, Raise Hand, Chat, Polls, Reactions, Virtual Background, Noise Suppression, Recording, Livestreaming, Breakout Rooms, and Moderation directly inside the Office app.
