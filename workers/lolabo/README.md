# LoLaBo: Cloudflare draft runner

The December 6 Actions job stopped at branch preparation, before the model ran: checkout used shallow history, the persistent automation branch was behind main, and rebasing treated an old root commit as conflicting with README. The legacy branch has one unique commit; keep it until its archived candidate is reviewed. The new runner never checks out, rebases, or pushes a Git branch at runtime.

## Recommended operation

- A Cloudflare Cron Trigger calls one named Durable Object, which starts a Node container on demand. The existing collector, writer and quality gate stay intact; the narrow container runner does not use the public server, its daemon, or its broadcast endpoints.
- The Durable Object persists an attempt marker before work starts, so overlapping or replayed triggers do not repeat a model call. The first safe readiness failure can recover at the next trigger; an ambiguous generation result is not retried automatically the same day. The next UTC day is independent. The runner has an eleven-minute hard deadline and Cloudflare's Cron limit is fifteen minutes.
- Results are create-only, draft-only Firestore documents. Existing published entries cannot be overwritten. Runtime has no GitHub or Discord credentials, never calls the public exporter or feeds and checks recent Firestore drafts for duplicates in addition to the repository snapshot. The Office workflow still needs human review and an explicit publication step. Gate approval is not AdSense approval. Illustrations labeled as measured results are held, even if the previous score passes.
- The runtime has no public route and is disabled by default. Secrets belong in Cloudflare's runtime secret store, never Git, the image build, or logs.
- Workers-only would require porting the Node collectors and Firestore integration and maintaining two implementations. A Cloudflare Container retains the tested Node code and does not require GitHub Actions runtime minutes; it does require Workers Paid and metered compute. See [Containers pricing](https://developers.cloudflare.com/containers/pricing/) and [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/). No billing or runtime resources were changed for this PR.

## Preflight and cutover

1. Run `npm --prefix agent ci`, `npm --prefix agent run build`, `node --test agent/evidenceFlags.test.cjs workers/lolabo/schedule.test.mjs`. Separately smoke-test the image against staging Firestore and a low-budget provider key; verify one Office draft, no new public URLs, and no outbound broadcast. Confirm the deployed Firestore rules restrict draft reads to authorized Office roles.
2. With approval and a Workers Paid account, use the current supported Wrangler and Docker locally, not Actions. Run `npx wrangler deploy --config workers/lolabo/wrangler.jsonc`; provision `FIREBASE_SERVICE_ACCOUNT` and `GEMINI_API_KEY` as runtime secrets. Keep the Worker unexposed. Do not build from a checkout containing unrelated local secrets.
3. After staging passes, disable **LoLaBo AI Agent** under GitHub Actions to prevent overlapping generators. Record the old branch and keep its history. Add a Cloudflare Cron schedule such as `0 3,4 * * *` and `LOLABO_ENABLED = "true"` in deployment configuration. The second check is for pre-start recovery; the Durable Object allows at most one paid attempt per UTC day. Confirm Cloudflare invocation outcome and one private draft; a deployed Worker alone does not prove the generator ran.
4. Rollback: remove the trigger or set the enable flag to false and redeploy. Leave the old workflow disabled unless explicitly switching back. Do not publish an existing draft merely to verify the migration.

No attempt is made to automatically promote historical archive entries or change AdSense.
