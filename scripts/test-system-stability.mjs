import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { detectFileKind, verifiedPdfBlob } from '../src/lib/filePreview.ts';
import { toDateValue } from '../src/lib/dateValue.ts';
import { publishRules } from './deploy-firestore-rules.mjs';
const require = createRequire(import.meta.url);
const { parseServiceRequest, errorMessage } = require('../agent/contracts.js');

test('service inputs reject malformed containers and typed generation fields', () => {
  for (const value of [null, [], 'topic', { topic: {} }, { title: [] }, { tags: ['safe', {}] }, { readTime: 'eleven' }, { author: [] }]) {
    assert.throws(() => parseServiceRequest(value));
  }
  assert.equal(parseServiceRequest({ topic: 'Storage engines', force: true }).topic, 'Storage engines');
  assert.equal(errorMessage(new Error('Failure')), 'Failure');
});

test('timestamps handle Firestore, serialized values and malformed input', () => {
  const date = new Date('2026-12-09T00:00:00Z');
  assert.equal(toDateValue({ toDate: () => date }).getTime(), date.getTime());
  assert.equal(toDateValue(date.toISOString()).getTime(), date.getTime());
  assert.ok(Number.isNaN(toDateValue({ toDate: () => 'not a Date' }).getTime()));
  assert.ok(Number.isNaN(toDateValue({}).getTime()));
});

test('document classifier preserves supported PDF, markdown and media previews', () => {
  assert.equal(detectFileKind('application/pdf', 'report.pdf'), 'pdf');
  assert.equal(detectFileKind('', 'notes.md'), 'markdown');
  assert.equal(detectFileKind('image/webp', 'portrait.webp'), 'image');
  assert.equal(detectFileKind('video/mp4', 'recording.mp4'), 'video');
});

test('PDF preview rejects HTML even if the extension and metadata claim PDF', () => {
  assert.throws(() => verifiedPdfBlob(new TextEncoder().encode('<script>parent.document</script>').buffer), /does not contain a PDF/);
  const blob = verifiedPdfBlob(new TextEncoder().encode('%PDF-1.4\n').buffer);
  assert.equal(blob.type, 'application/pdf');
});

test('rules release verifies the deployed target and preserves an unchanged ruleset', async () => {
  const projectId = 'demo-lorapok-rules';
  const name = `projects/${projectId}/rulesets/existing`;
  let calls = 0;
  const result = await publishRules({ projectId, content: 'existing rules', request: async () => {
    calls++;
    return calls === 1 ? { rulesetName: name } : { source: { files: [{ name: 'firestore.rules', content: 'existing rules' }] } };
  } });
  assert.equal(result.rulesetName, name);
  assert.equal(calls, 2);
});

test('rules release rejects an unexpected project before publishing', async () => {
  let calls = 0;
  await assert.rejects(publishRules({ projectId: 'demo-local', content: 'rules', request: async () => {
    calls++;
    return calls === 1 ? null : { name: 'projects/unrelated/rulesets/other' };
  } }), /Unexpected ruleset project/);
});
