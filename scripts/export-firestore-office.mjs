/**
 * Writes an Office collection export to stdout.
 * Requires FIREBASE_SERVICE_ACCOUNT (JSON or base64) already in the environment.
 * Does not print credential material.
 */
import { readFileSync } from 'node:fs';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
if (!raw) {
  console.error('FIREBASE_SERVICE_ACCOUNT is not set. Export from the Firebase console or set that variable from the vault without printing it.');
  process.exit(1);
}
let serviceAccount;
try {
  serviceAccount = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
} catch {
  console.error('FIREBASE_SERVICE_ACCOUNT is not valid JSON');
  process.exit(1);
}

const { default: admin } = await import('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();
const names = ['users', 'office_invites', 'office_documents', 'chat_rooms', 'chat_presence', 'parasito_channels', 'sso_apps', 'sso_access', 'rbac_audit'];
const exportData = {};
for (const name of names) {
  const snap = await db.collection(name).get();
  exportData[name] = snap.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
}
process.stdout.write(JSON.stringify(exportData));
