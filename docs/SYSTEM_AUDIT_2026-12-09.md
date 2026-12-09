# Lorapok system audit and stability release — 9 December 2026

Scope: public website, Office UI, LoLaBo, authorization rules, SSO/mailbox/social
worker contracts, publishing and release pipeline. These results describe tested
surfaces and do not claim that every possible defect has been discovered.

## Repair plan and results

| Order | Finding | Repair and acceptance |
| --- | --- | --- |
| 1 | Private-chat messages did not enforce room membership | Reproduced the defect, restricted all message operations to authorized rooms, preserved sender identity and immutable room membership; emulator regressions pass. Rules published and verified before the frontend release. |
| 2 | Team Chat query violated room rules and lacked `where` import | Query only public channels/current memberships; load latest 150 messages; expire typing indicators and count online presence accurately. |
| 3 | Office authorization trusted browser caches | Require server-confirmed roles, reject cached-only snapshots, ignore disposed subscriptions; clear stale trusted-device state and revoked local trust. |
| 4 | Build did not type-check application projects | Replace the empty-root check with `tsc -b`; fix exposed application errors and introduce shared agent post, config and provider-response contracts. |
| 5 | Lint failed with 286 errors and 5 warnings | Resolve findings without disabling rules. Final lint: **0 errors, 0 warnings**. Precise final inventory is in `SYSTEM_AUDIT_LINT_BACKLOG_2026-12-09.json`. |
| 6 | Mailbox and meeting lifecycle defects | Scope message results/profile edits to mailbox selection, discard stale requests, avoid subscription resets from callback identity, and use deterministic fallback room names. |
| 7 | File previews accepted arbitrary document content | Verify PDF bytes and force PDF MIME before invoking the native renderer. Browser test rejects disguised HTML without parent access and visibly renders a valid PDF. |
| 8 | Uploaded files lost metadata after refresh; failed uploads stored nonpersistent blob links | Preserve file metadata in remote snapshots; report storage failure and create no shared document when upload fails. |
| 9 | Routing and keyboard defects | Clear noindex page/article 404s; tolerate malformed URL anchors; contain and restore dialog focus; use operable agent/team buttons and labeled search actions; fix double-counted skills. |
| 10 | Sparse static catalog and inconsistent metadata | Publish real catalog content/links before JavaScript, bound metadata, normalize article heading progression, escape JSON-LD and reject unsafe output slugs. |
| 11 | Unnecessary frontend payload | Lazy-load the homepage independently; About makes no Firebase resource request. Keep originals and use sized WebP portraits: card payload reduced 97.7%. |
| 12 | Misleading success and generated evidence | Do not claim subscription success after a failed save; remove fabricated default claps; label synthetic benchmark figures as illustrations; use strict Mermaid security. |
| 13 | Vulnerable transitive dependency | Compatible root and agent dependency updates; audits report zero vulnerabilities. |
| 14 | LoLaBo CI failed to push its automation branch | Observed `stale info` in the failed run. Fetch the actual automation tip before `--force-with-lease`, and capture publication changes before committing rather than checking an emptied index. |
| 15 | Frontend deployment omitted rules and quality gates | Add lint/tests/agent build and a verified, idempotent Firebase Rules release. Embed `release.json` with the deployment commit for live verification. |
| 16 | Private Firestore access did not enforce the Office MFA requirement | Reproduced a single-factor administrator reading private records. Require verified email and Firebase second-factor claim for active-role access, private user data/chat and device writes. Keep own-profile/invitation setup and device-metadata reads available before MFA. Browser leases/PIN/cross-tab unlocks also require the Firebase claim. Expanded RBAC/chat emulator regressions cover valid MFA, absent/invalid claims and onboarding. |

## Validation

- `npm run validate`: application and agent types, production build, prerender,
  regression tests and lint pass. Existing editorial warnings are reported
  separately; short manual product notes are not padded with invented content.
- Node regression suite includes SSO/social/mailbox boundaries, encryption and
  tamper rejection, consent, JSON-LD/output-path checks, timestamp parsing, API
  request validation, PDF verification and rules-release safeguards.
- Chat authorization and existing Office RBAC scenarios pass against the local
  Firestore emulator; negative tests intentionally produce permission-denied logs.
- Browser checks cover public routes at 390px and 1440px, noindex missing routes,
  malformed anchors, search and modal keyboard behavior, and portrait delivery.
- Rendered About page has zero axe violations in the tested viewport. This is
  a sampled accessibility check, not a whole-site certification.
- Original user files `card` and `keep` remain untouched and excluded from Git.
- PR #69 deployed successfully at commit `4bbe18186a81d5b9bb5258a49e61439712485f26`;
  the release pipeline verified the existing matching Firestore ruleset.
- Live SSO, social publisher, mailbox `/api/health`, and Office observability
  health endpoints all return HTTP 200.
- Inventory-only LoLaBo verification confirmed the branch lease repair and exposed
  an organization policy prohibiting Actions-created PRs. Preserve that policy:
  save the branch and surface the maintainer review link in the workflow summary;
  other PR creation errors remain failures. AI generation and messaging were skipped.

## Release procedure

1. Read current configuration and deployed hosting before making changes.
2. Run local gates, browser checks and emulator regressions.
3. Import the existing matching portal service account into the encrypted `cred`
   vault; synchronize the existing GitHub release secret directly from the vault.
4. Publish and read back the Firestore release to close the authorization gap.
5. Push the repair branch, open/review a PR, and merge under the user's explicit
   instruction to push, merge and deploy.
6. Use the repository's verified GitHub Pages deployment: the site is currently
   served there and the repository is public. No paid Actions, skip-CI tokens,
   credential exposure, infrastructure migration or production test identities.
7. Verify the deployed commit using `/release.json` and repeat public browser
   checks. Check LoLaBo's inventory-only workflow without generating paid AI
   content or sending test messages.

Firebase release implementation follows the official [Rules API reference](https://firebase.google.com/docs/reference/rules/rest/v1/projects.releases/patch).

## Selected tool evidence and limits

- Firecrawl: live rendered homepage/links; TinyFish: independent route and metadata
  extraction; OpenSEO: bounded 30-page crawl, 37 initial SEO findings.
- OpenSEO Lighthouse completed 5/20 samples; two timed out and 13 lacked provider
  credits. No additional paid run was requested. About mobile baseline was 50
  performance / 18.54s LCP; code and image changes are verified locally, not
  represented as a new live Lighthouse score.
- Refero remote access reports an inactive subscription. Its installed audit
  methodology was used with actual browser evidence and the existing design.
- Consensus keyboard-navigation research informed interactive checks; research
  results are not application-defect evidence. Magnific capabilities were checked;
  existing assets were preserved and no unrelated generation was purchased.
- The standalone ai-graphic-design canvas workflow is unnecessary for code repair.
- The Chrome extension bridge reports unavailable. Public Chromium checks and
  emulator authorization tests are recorded separately from authenticated manual
  acceptance; no identity challenge or security control was bypassed.
