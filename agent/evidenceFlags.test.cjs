const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceFlags } = require('./evidenceFlags.js');
test('holds an embedded illustration called empirical', () => {
  assert.equal(evidenceFlags('![Empirical throughput](data:image/svg+xml,%3Csvg)').length, 1);
});
test('does not mislabel an explicitly illustrative figure', () => {
  assert.equal(evidenceFlags('![Illustrative benchmark results](data:image/svg+xml,%3Csvg)').length, 0);
});
