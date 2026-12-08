import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export async function publishRules({ projectId, content, request }) {
  const base = `https://firebaserules.googleapis.com/v1/projects/${projectId}`;
  const releaseName = `projects/${projectId}/releases/cloud.firestore`;
  const current = await request(`${base}/releases/cloud.firestore`, { allowMissing: true });
  if (current?.rulesetName) {
    const previous = await request(`https://firebaserules.googleapis.com/v1/${current.rulesetName}`);
    if (previous.source?.files?.some((file) => file.name === 'firestore.rules' && file.content === content)) return current;
  }
  const ruleset = await request(`${base}/rulesets`, { method: 'POST', body: { source: { files: [{ name: 'firestore.rules', content }] } } });
  if (!ruleset.name?.startsWith(`projects/${projectId}/rulesets/`)) throw new Error('Unexpected ruleset project');
  const release = { name: releaseName, rulesetName: ruleset.name };
  const deployed = current
    ? await request(`${base}/releases/cloud.firestore`, { method: 'PATCH', body: { release, updateMask: 'rulesetName' } })
    : await request(`${base}/releases`, { method: 'POST', body: release });
  const verified = await request(`${base}/releases/cloud.firestore`);
  if (verified.rulesetName !== ruleset.name) throw new Error('Rules release verification failed');
  return deployed;
}

async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID || 'lorapok-labs';
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is required for the rules release');
  const credentials = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (credentials.project_id !== projectId) throw new Error('Service account and release project do not match');
  const requireAgent = createRequire(new URL('../agent/package.json', import.meta.url));
  const { GoogleAuth } = requireAgent('google-auth-library');
  const auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const token = await auth.getAccessToken();
  const request = async (url, options = {}) => {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404 && options.allowMissing) return null;
    if (!response.ok) throw new Error(`Firebase Rules API request failed (${response.status})`);
    return response.json();
  };
  const release = await publishRules({ projectId, content: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), request });
  console.log(`Verified Firestore rules release: ${release.rulesetName}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
