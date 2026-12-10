import test from 'node:test';
import assert from 'node:assert/strict';
import { runSlot } from './schedule.mjs';
const now = Date.parse('2026-12-06T03:00:00Z');
const db = () => Object.assign(new Map(), { put(key, value) { this.set(key, value); } });

test('only one generation per day, even if the cron repeats', async () => {
  const store = db();
  let n = 0;
  const prepare = async () => async () => { n++; };
  assert.equal(await runSlot(store, now, prepare), 'complete');
  assert.equal(await runSlot(store, now + 3600_000, prepare), 'already-attempted');
  assert.equal(await runSlot(store, now - 86400_000, prepare), 'already-attempted');
  assert.equal(await runSlot(store, now + 86400_000, prepare), 'complete');
  assert.equal(n, 2);
});
test('a readiness error is retryable without consuming the slot', async () => {
  const store = db();
  await assert.rejects(runSlot(store, now, async () => { throw Error('cold start'); }));
  assert.equal(store.has('last-run'), false);
  assert.equal(await runSlot(store, now, async () => async () => {}), 'complete');
});
test('an ambiguous or failed generation does not cause a second model call', async () => {
  const store = db();
  await assert.rejects(runSlot(store, now, async () => async () => { throw Error('timeout'); }));
  assert.equal(store.get('last-run').state, 'failed');
  assert.equal(await runSlot(store, now, async () => { assert.fail('should not retry'); }), 'already-attempted');
});
