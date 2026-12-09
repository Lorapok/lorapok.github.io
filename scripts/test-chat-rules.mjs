import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, or, query, setDoc, updateDoc, where } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-lorapok-chat',
  firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
const dbFor = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_second_factor: "totp" } }).firestore();
const room = (db, id) => doc(db, 'chat_rooms', id);
const message = (db, id = 'private', msgId = 'original') => doc(db, 'chat_rooms', id, 'messages', msgId);
const original = { senderUid: 'alice', text: 'Private', createdAtMs: 10, reactions: {}, readBy: ['alice'], pinned: false };

try {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [uid, role, status] of [['alice', 'teammate', 'active'], ['bob', 'editor', 'active'], ['outsider', 'teammate', 'active'], ['pending', 'viewer', 'pending'], ['suspended', 'editor', 'suspended']]) {
      await setDoc(doc(db, 'users', uid), { uid, email: `${uid}@example.com`, role, status });
    }
    await setDoc(room(db, 'private'), { type: 'dm', name: 'Private', memberUids: ['alice', 'bob'] });
    await setDoc(room(db, 'general'), { type: 'channel', name: 'general', memberUids: ['alice'] });
    await setDoc(message(db), original);
    await setDoc(message(db, 'general'), original);
  });
  const alice = dbFor('alice');
  const bob = dbFor('bob');
  const outsider = dbFor('outsider');
  const singleFactorAlice = env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true }).firestore();
  await assertFails(getDoc(message(singleFactorAlice)));
  await assertFails(getDoc(message(singleFactorAlice, 'general')));
  await assertFails(setDoc(message(singleFactorAlice, 'private', 'single-factor'), original));
  for (const db of [outsider, dbFor('pending'), dbFor('suspended'), env.unauthenticatedContext().firestore()]) {
    await assertFails(getDoc(message(db)));
    await assertFails(getDocs(collection(db, 'chat_rooms', 'private', 'messages')));
    await assertFails(setDoc(message(db, 'private', 'injected'), { ...original, senderUid: 'outsider' }));
    await assertFails(updateDoc(message(db), { reactions: { spam: ['outsider'] } }));
    await assertFails(deleteDoc(message(db)));
  }
  await assertSucceeds(getDoc(message(alice)));
  await assertSucceeds(getDoc(message(bob)));
  await assertSucceeds(getDoc(message(outsider, 'general')));
  await assertSucceeds(updateDoc(message(bob), { readBy: ['alice', 'bob'], pinned: true }));
  await assertSucceeds(updateDoc(message(alice), { text: 'Edited', edited: true }));
  await assertFails(updateDoc(message(alice), { senderUid: 'outsider' }));
  await assertFails(updateDoc(message(alice), { createdAtMs: 11 }));
  await assertFails(updateDoc(message(bob), { text: 'Forged edit' }));
  await assertFails(updateDoc(room(alice, 'private'), { memberUids: ['alice', 'outsider'] }));
  await assertFails(updateDoc(room(alice, 'private'), { type: 'channel' }));
  await assertFails(setDoc(room(alice, 'malformed'), { type: 'dm', memberUids: ['alice'] }));
  await assertFails(setDoc(room(alice, 'unknown-type'), { type: 'public', memberUids: ['alice', 'bob'] }));
  await assertSucceeds(updateDoc(room(alice, 'private'), { 'typingBy.alice': { name: 'Alice', atMs: 12 } }));
  await assertSucceeds(setDoc(room(alice, 'new'), { type: 'dm', memberUids: ['alice', 'bob'] }));
  await assertFails(getDocs(collection(outsider, 'chat_rooms')));
  const visible = await assertSucceeds(getDocs(query(collection(outsider, 'chat_rooms'), or(
    where('type', '==', 'channel'), where('memberUids', 'array-contains', 'outsider'),
  ))));
  assert.deepEqual(visible.docs.map((d) => d.id), ['general']);
  console.log('Chat rules passed: private-room isolation, sender integrity, immutable membership and visible-room query.');
} finally {
  await env.cleanup();
}
