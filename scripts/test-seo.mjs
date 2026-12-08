import assert from 'node:assert/strict';
import test from 'node:test';
import { isSafeBlogSlug, serializeJsonLd, truncateMetadata } from '../src/lib/seoMetadata.mjs';

test('structured article data cannot close its enclosing script tag', () => {
  const value = { headline: '</script><script>alert("injected")</script>&' };
  const encoded = serializeJsonLd(value);
  assert.equal(encoded.includes('<'), false);
  assert.deepEqual(JSON.parse(encoded), value);
});

test('blog output refuses path traversal, markup and noncanonical slugs', () => {
  for (const slug of ['../index', '/etc/hosts', 'a/b', '%2e%2e', '<script>', 'a?b', '', 'UPPER', 'a--b']) {
    assert.equal(isSafeBlogSlug(slug), false, slug);
  }
  assert.equal(isSafeBlogSlug('lorapok-retail-2026'), true);
});

test('metadata fits search snippets without changing short copy', () => {
  const original = 'A readable title';
  assert.equal(truncateMetadata(original, 60), original);
  const long = 'A long but readable project description '.repeat(10);
  const shortened = truncateMetadata(long, 160);
  assert.ok(shortened.length <= 160);
  assert.ok(shortened.endsWith('…'));
  assert.ok(long.startsWith(shortened.slice(0, -1)));
});
