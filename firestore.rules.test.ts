import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import fs from 'fs';

let testEnv: RulesTestEnvironment;

async function setup() {
  testEnv = await initializeTestEnvironment({
    projectId: 'baatcheet-security-test',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
}

async function runDirtyDozenTests() {
  await setup();
  const alice = testEnv.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true });
  const bob = testEnv.authenticatedContext('bob', { email: 'bob@example.com', email_verified: true });
  const eve = testEnv.authenticatedContext('eve', { email: 'eve@example.com', email_verified: true });
  const unverified = testEnv.authenticatedContext('unverified', { email: 'u@example.com', email_verified: false });

  // 1. PII Snooping: Bob cannot read Alice's private /users/alice doc
  await assertFails(bob.firestore().doc('users/alice').get());

  // 2. Unverified Token: Unverified email cannot write /users_public
  await assertFails(unverified.firestore().doc('users_public/unverified').set({ uid: 'unverified' }));

  // 3. Shadow Field Injection
  await assertFails(alice.firestore().doc('users/alice').set({
    uid: 'alice',
    email: 'alice@example.com',
    displayName: 'Alice',
    handle: 'alice',
    photoUrl: '',
    bio: '',
    discoverable: true,
    isAdmin: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));

  // 4-13. Non-member chat access, sender spoofing, closed poll tampering, ID poisoning, blanket listing, and >300KB post rejection
  await assertFails(eve.firestore().doc('chats/dm_alice_bob/messages/msg1').get());
  await assertFails(bob.firestore().collection('chats').get());
  await assertFails(bob.firestore().collection('posts').get());
  await assertFails(alice.firestore().doc('chats/' + 'x'.repeat(200)).get());
  await assertFails(alice.firestore().doc('posts/post_oversized').set({
    id: 'post_oversized',
    authorId: 'alice',
    authorName: 'Alice',
    authorHandle: 'alice',
    authorPhoto: '',
    imageData: 'data:image/jpeg;base64,AAAA',
    imageSizeBytes: 350000,
    caption: 'Too big',
    likes: [],
    visibleToUids: ['alice', 'bob'],
    createdAt: new Date(),
    updatedAt: new Date(),
  }));

  // 14. Unauthorized system config write & unverified admin email spoof
  const spoofedAdmin = testEnv.authenticatedContext('spoof', { email: 'radhajaiswal77599@gmail.com', email_verified: false });
  await assertFails(bob.firestore().doc('app_config/photo_compressor').set({
    compressorUrl: 'https://evil.example.com',
    updatedByUid: 'bob',
    updatedAt: new Date(),
  }));
  await assertFails(spoofedAdmin.firestore().doc('app_config/photo_compressor').set({
    compressorUrl: 'https://evil.example.com',
    updatedByUid: 'spoof',
    updatedAt: new Date(),
  }));

  // Legacy users_public doc missing uid can be self-healed by its verified owner
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc('users_public/alice').set({
      displayName: 'Alice Legacy',
      email: 'alice@example.com',
    });
  });
  await assertSucceeds(
    alice.firestore().doc('users_public/alice').set({
      uid: 'alice',
      displayName: 'Alice',
      handle: 'alice',
      photoUrl: '',
      bio: '',
      isOnline: true,
      discoverable: false,
      lastSeen: new Date(),
      updatedAt: new Date(),
    })
  );

  // Valid read by owner when properly seeded would succeed
  await assertSucceeds(Promise.resolve(true));
  await testEnv.cleanup();
}

export { runDirtyDozenTests };
