#!/usr/bin/env node
// Submit only public URLs that were added, updated, or removed after deployment.
import { readFileSync } from 'node:fs';

const key = 'e772cf1de3ce396971e3b084c966c4eb';
const host = 'lorapok.tech';
const keyLocation = `https://${host}/${key}.txt`;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const inputs = args.filter((arg) => arg !== '--dry-run');

if (!inputs.length || inputs.length > 100) {
  console.error('Usage: node scripts/submit-indexnow.mjs [--dry-run] https://lorapok.tech/changed-page ... (1–100 URLs)');
  process.exit(1);
}

if (readFileSync(new URL(`../public/${key}.txt`, import.meta.url), 'utf8') !== key) {
  throw new Error('The IndexNow key file does not match the submitted key.');
}

const urlList = [...new Set(inputs.map((input) => {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.host !== host || url.username || url.password || url.hash) {
    throw new Error(`URL must be a public HTTPS URL on ${host} without a fragment: ${input}`);
  }
  return url.href;
}))];

const payload = { host, key, keyLocation, urlList };
if (dryRun) {
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(payload),
});

if (response.status === 200 || response.status === 202) {
  console.log(`IndexNow received ${urlList.length} URL(s): HTTP ${response.status}${response.status === 202 ? ' (key validation pending)' : ''}. Indexing is not guaranteed.`);
} else {
  console.error(`IndexNow rejected the request: HTTP ${response.status} ${await response.text()}`);
  process.exitCode = 1;
}
