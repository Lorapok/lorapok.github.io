# Lorapok.tech Ecosystem & Office Upgrade Roadmap

## 1. Office Panel Fixes & Routing
- [x] Support `/office` and `/office/*` routes alongside `/dev` in `src/main.tsx` and `scripts/postbuild.js`
- [x] Fix `OfficeGate` / `DevModePortal` panel state, error boundaries, and Firestore module sync
- [x] Verify all existing Office panels render and function without runtime errors

## 2. Jitsi Meet Full Integration & Self-Hosting (`jitsi.github.io/handbook/docs/intro`)
- [x] Analyze Jitsi architecture (Prosody XMPP, Jicofo, JVB SFU, Jibri, Jigasi, IFrame External API)
- [x] Build full in-app `JitsiMeetingRoom` component using Jitsi External IFrame API inside Office Meetings
- [x] Implement all Jitsi features: Lobby, Password/JWT lock, Tile view, Screen share, Raise hand, Chat, Polls, Reactions, Audio/Video device controls, Virtual background, Recording/Streaming (Jibri), Breakout rooms, Participant moderation
- [x] Add self-hosted Jitsi Meet Docker stack (`infra/jitsi-meet/`) configured for our host (within 5 GB footprint)

## 3. LoLaBo Autonomous Publishing Fix (Every 1 Hour)
- [x] Fix `automation/lolabo` branch rebase failure in `.github/workflows/lolabo-agent.yml`
- [x] Ensure hourly cron (`17 * * * *`) with `INTERVAL_HOURS: 1` publishes cleanly and triggers broadcast
- [x] Upgrade `LoLaBoPanel.tsx` with hourly cadence status, run telemetry, and manual force-run controls

## 4. Top Auto-Scroller News Header
- [x] Build accessible `NewsTicker` component with auto-scroll, pause-on-hover, and `prefers-reduced-motion` support
- [x] Wire live Lorapok Labs news, product launches, and latest LoLaBo research headlines in `Layout.tsx`

## 5. New Software Catalog, Live Business Goods & Social Links
- [x] Add all new Lorapok Labs software to `src/data/lorapok.ts` (Lorapok Office & Jitsi Meet, Lorance, Lorapok IELTS, Majhi GPT alongside Lorapok Retail, LoraHost, Media Player, Automate, SeeYou, API Atlas, Loragent, Bab.La, AswitchI, Hadi-Memoriam)
- [x] Verify `src/data/commerceCatalog.ts` & `CommerceShowcase.tsx` showcase live LoraHost and Lorapok Retail / Inventory business products
- [x] Add complete social media links (GitHub, LinkedIn, X/Twitter, Reddit, YouTube, Facebook, Instagram, Threads, Discord, Email) in `Footer.tsx`

## 6. Native Cross-Platform App Experience (Ubuntu, macOS, Windows, iOS, Android)
- [x] Upgrade `public/office.webmanifest`, `index.html` platform meta tags, and `public/sw.js`

## 7. Microservice & Database Architecture
- [x] Design & implement `workers/lorapok-gateway/` (Cloudflare Worker + D1 SQL schema) for cross-app microservice interconnection
- [x] Add `src/lib/microservices.ts` and `src/dev/panels/MicroservicesPanel.tsx` service registry & health/event bridge
- [x] Update `firestore.rules` for `office_documents`, `office_news`, `microservice_registry`, and `jitsi_meetings`

## 8. Office Documents Page
- [x] Build `src/dev/panels/DocumentsPanel.tsx` for managing Office SOPs, Architecture docs, Runbooks, Legal & Meeting Notes with Markdown preview, search, tags, and export
- [x] Wire `documents` panel into `DevModePortal.tsx` and `rbac.ts`

## 9. Verification, PR, Merge & Deploy
- [x] Run `npm run build`, `npm run test:sso`, `npm run test:social`
- [x] Update `todo.md` checkboxes, commit, push, open PR, merge to `main`, and verify deployment
