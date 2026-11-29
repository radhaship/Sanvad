import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

const PRIV_KEY_STORAGE = 'sanvad_e2e_priv_jwk';
const PUB_KEY_STORAGE = 'sanvad_e2e_pub_jwk';
const KEY_RING_STORAGE = 'sanvad_e2e_keyring';
const IDB_NAME = 'sanvad_e2ee_db';
const IDB_STORE = 'keys';
const MAX_KEYRING_ENTRIES = 25;

export const E2EE_UNDECRYPTABLE_MARKER = '__SANVAD_E2EE_UNDECRYPTABLE__';
export const E2EE_DECRYPTING_MARKER = '__SANVAD_E2EE_DECRYPTING__';

export function isE2EEPlaceholderText(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.startsWith('ENC:') ||
    trimmed === E2EE_UNDECRYPTABLE_MARKER ||
    trimmed === E2EE_DECRYPTING_MARKER
  );
}

interface StoredKeyBundle {
  priv: JsonWebKey;
  pub: JsonWebKey;
  createdAt?: number;
}

interface ExportedKeyPayload {
  v: 1;
  uid: string;
  active: StoredKeyBundle;
  ring: StoredKeyBundle[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(IDB_STORE)) {
          dbInst.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbValue<T>(key: string): Promise<T | null> {
  const idb = await openKeyDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbValue<T>(key: string, value: T): Promise<void> {
  const idb = await openKeyDb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function isValidBundle(val: unknown): val is StoredKeyBundle {
  if (!val || typeof val !== 'object') return false;
  const candidate = val as Partial<StoredKeyBundle>;
  return Boolean(
    candidate.priv &&
      typeof candidate.priv === 'object' &&
      candidate.priv.kty === 'RSA' &&
      candidate.pub &&
      typeof candidate.pub === 'object' &&
      candidate.pub.kty === 'RSA'
  );
}

function bundleKeyId(bundle: StoredKeyBundle): string {
  return String(bundle.pub.n || JSON.stringify(bundle.pub));
}

function dedupeBundles(bundles: StoredKeyBundle[]): StoredKeyBundle[] {
  const seen = new Set<string>();
  const out: StoredKeyBundle[] = [];
  for (const b of bundles) {
    if (!isValidBundle(b)) continue;
    const id = bundleKeyId(b);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(b);
    if (out.length >= MAX_KEYRING_ENTRIES) break;
  }
  return out;
}

async function loadStoredBundle(uid: string): Promise<StoredKeyBundle | null> {
  try {
    const rawPriv = localStorage.getItem(`${PRIV_KEY_STORAGE}_${uid}`);
    const rawPub = localStorage.getItem(`${PUB_KEY_STORAGE}_${uid}`);
    if (rawPriv && rawPub) {
      const parsed: StoredKeyBundle = {
        priv: JSON.parse(rawPriv) as JsonWebKey,
        pub: JSON.parse(rawPub) as JsonWebKey,
      };
      if (isValidBundle(parsed)) {
        void writeIdbValue(uid, parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error loading local E2EE keys:', err);
  }

  const fromIdb = await readIdbValue<StoredKeyBundle>(uid);
  if (fromIdb && isValidBundle(fromIdb)) {
    try {
      localStorage.setItem(`${PRIV_KEY_STORAGE}_${uid}`, JSON.stringify(fromIdb.priv));
      localStorage.setItem(`${PUB_KEY_STORAGE}_${uid}`, JSON.stringify(fromIdb.pub));
    } catch {
      // Ignore localStorage quota failures
    }
    return fromIdb;
  }

  return null;
}

async function saveActiveBundle(uid: string, bundle: StoredKeyBundle): Promise<void> {
  try {
    localStorage.setItem(`${PRIV_KEY_STORAGE}_${uid}`, JSON.stringify(bundle.priv));
    localStorage.setItem(`${PUB_KEY_STORAGE}_${uid}`, JSON.stringify(bundle.pub));
  } catch {
    // Ignore localStorage quota failures
  }
  await writeIdbValue(uid, bundle);
}

async function loadKeyRingBundles(uid: string): Promise<StoredKeyBundle[]> {
  let localRing: StoredKeyBundle[] = [];
  try {
    const raw = localStorage.getItem(`${KEY_RING_STORAGE}_${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        localRing = parsed.filter(isValidBundle);
      }
    }
  } catch {
    // Ignore parse errors
  }

  const idbRingRaw = await readIdbValue<StoredKeyBundle[]>(`ring:${uid}`);
  const idbRing = Array.isArray(idbRingRaw) ? idbRingRaw.filter(isValidBundle) : [];
  const active = await loadStoredBundle(uid);

  const merged = dedupeBundles([
    ...(active ? [active] : []),
    ...localRing,
    ...idbRing,
  ]);

  if (merged.length > 0 && (localRing.length === 0 || idbRing.length === 0)) {
    await saveKeyRingBundles(uid, merged);
  }

  return merged;
}

async function saveKeyRingBundles(uid: string, bundles: StoredKeyBundle[]): Promise<void> {
  const deduped = dedupeBundles(bundles);
  try {
    localStorage.setItem(`${KEY_RING_STORAGE}_${uid}`, JSON.stringify(deduped));
  } catch {
    // Ignore localStorage quota failures
  }
  await writeIdbValue(`ring:${uid}`, deduped);
}

async function importPrivateRsaKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return window.crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['decrypt']
  );
}

async function importPublicRsaKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return window.crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['encrypt']
  );
}

async function publishUserPublicKey(uid: string, pubKeyStr: string): Promise<void> {
  try {
    const pubDocRef = doc(db, 'users_public', uid);
    const pubSnap = await getDoc(pubDocRef);
    if (pubSnap.exists() && pubSnap.data()?.publicKey !== pubKeyStr) {
      await updateDoc(pubDocRef, {
        publicKey: pubKeyStr,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.error('Failed to publish E2EE public key to users_public:', err);
  }

  try {
    const privDocRef = doc(db, 'users', uid);
    const privSnap = await getDoc(privDocRef);
    if (privSnap.exists() && privSnap.data()?.publicKey !== pubKeyStr) {
      await updateDoc(privDocRef, {
        publicKey: pubKeyStr,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.error('Failed to publish E2EE public key to users:', err);
  }
}

export async function getOrGenerateUserKeyPair(uid: string): Promise<CryptoKey> {
  const existing = await loadStoredBundle(uid);
  if (existing) {
    try {
      const privKey = await importPrivateRsaKey(existing.priv);
      const ring = await loadKeyRingBundles(uid);
      await saveKeyRingBundles(uid, [existing, ...ring]);
      void publishUserPublicKey(uid, JSON.stringify(existing.pub));
      return privKey;
    } catch (err) {
      console.error('Error importing stored E2EE private key, regenerating:', err);
    }
  }

  const keyPair = await window.crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );

  const exportedPriv = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const exportedPub = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const bundle: StoredKeyBundle = {
    priv: exportedPriv,
    pub: exportedPub,
    createdAt: Date.now(),
  };

  await saveActiveBundle(uid, bundle);
  const existingRing = await loadKeyRingBundles(uid);
  await saveKeyRingBundles(uid, [bundle, ...existingRing]);

  await publishUserPublicKey(uid, JSON.stringify(exportedPub));
  return keyPair.privateKey;
}

export async function loadUserKeyRing(uid: string): Promise<CryptoKey[]> {
  const bundles = await loadKeyRingBundles(uid);
  const keys: CryptoKey[] = [];
  for (const b of bundles) {
    try {
      keys.push(await importPrivateRsaKey(b.priv));
    } catch {
      // Skip corrupted entries
    }
  }
  if (keys.length === 0) {
    keys.push(await getOrGenerateUserKeyPair(uid));
  }
  return keys;
}

export async function exportE2EEKeyBundle(uid: string): Promise<string> {
  await getOrGenerateUserKeyPair(uid);
  const active = await loadStoredBundle(uid);
  if (!active) {
    throw new Error('Could not load encryption keys from this device.');
  }
  const ring = await loadKeyRingBundles(uid);
  const payload: ExportedKeyPayload = {
    v: 1,
    uid,
    active,
    ring: dedupeBundles([active, ...ring]),
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return `SANVAD-KEY-V1:${bytesToBase64(jsonBytes)}`;
}

export async function importE2EEKeyBundle(
  uid: string,
  rawCode: string
): Promise<{ keyRing: CryptoKey[]; restoredCount: number }> {
  const trimmed = rawCode.trim();
  if (!trimmed.startsWith('SANVAD-KEY-V1:')) {
    throw new Error('Invalid sync key format. Copy the full SANVAD-KEY-V1 code from your other device.');
  }

  let parsed: ExportedKeyPayload;
  try {
    const b64 = trimmed.slice('SANVAD-KEY-V1:'.length).trim();
    const json = new TextDecoder().decode(base64ToBytes(b64));
    parsed = JSON.parse(json) as ExportedKeyPayload;
  } catch {
    throw new Error('Could not read the sync key. Make sure you pasted the entire key code.');
  }

  if (!parsed || parsed.v !== 1 || !isValidBundle(parsed.active)) {
    throw new Error('This sync key is incomplete or corrupted.');
  }

  if (parsed.uid && parsed.uid !== uid) {
    throw new Error('This sync key belongs to a different Sanvad account.');
  }

  // Validate active private + public key before saving
  try {
    await importPrivateRsaKey(parsed.active.priv);
    await importPublicRsaKey(parsed.active.pub);
  } catch {
    throw new Error('This sync key contains invalid RSA credentials.');
  }

  const importedBundles: StoredKeyBundle[] = [parsed.active];
  if (Array.isArray(parsed.ring)) {
    for (const entry of parsed.ring) {
      if (!isValidBundle(entry)) continue;
      try {
        await importPrivateRsaKey(entry.priv);
        importedBundles.push(entry);
      } catch {
        // Ignore invalid legacy ring item
      }
    }
  }

  const currentRing = await loadKeyRingBundles(uid);
  const merged = dedupeBundles([...importedBundles, ...currentRing]);

  await saveActiveBundle(uid, parsed.active);
  await saveKeyRingBundles(uid, merged);
  await publishUserPublicKey(uid, JSON.stringify(parsed.active.pub));

  const keyRing = await loadUserKeyRing(uid);
  return {
    keyRing,
    restoredCount: importedBundles.length,
  };
}

export async function getOwnPublicKey(uid: string): Promise<CryptoKey | null> {
  try {
    const bundle = await loadStoredBundle(uid);
    if (!bundle) return null;
    return await importPublicRsaKey(bundle.pub);
  } catch (err) {
    console.error('Error loading own E2EE public key:', err);
    return null;
  }
}

export async function getPeerPublicKey(peerUid: string): Promise<CryptoKey | null> {
  try {
    const publicUserDoc = await getDoc(doc(db, 'users_public', peerUid));
    if (!publicUserDoc.exists()) return null;
    const data = publicUserDoc.data();
    if (!data?.publicKey || typeof data.publicKey !== 'string') return null;

    const pubJwk = JSON.parse(data.publicKey) as JsonWebKey;
    return await importPublicRsaKey(pubJwk);
  } catch (err) {
    console.error('Error fetching peer public key:', err);
    return null;
  }
}

export async function encryptE2EEMessage(text: string, peerPubs: CryptoKey[]): Promise<string> {
  if (peerPubs.length === 0) return text;

  try {
    const aesKey = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encodedText = new TextEncoder().encode(text);
    const ciphertext = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      encodedText
    );

    const rawAesKey = await window.crypto.subtle.exportKey('raw', aesKey);

    const encryptedKeys: string[] = [];
    for (const pub of peerPubs) {
      const encKeyBuf = await window.crypto.subtle.encrypt(
        { name: 'RSA-OAEP' },
        pub,
        rawAesKey
      );
      encryptedKeys.push(bytesToBase64(new Uint8Array(encKeyBuf)));
    }

    const payload = {
      v: 1,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(ciphertext)),
      eks: encryptedKeys,
    };

    const result = `ENC:${JSON.stringify(payload)}`;
    // Ensure Firestore 4000-byte message text limit is never breached mid-JSON
    if (new TextEncoder().encode(result).length > 3950) {
      return text;
    }
    return result;
  } catch (err) {
    console.error('E2EE encryption error:', err);
    return text;
  }
}

export async function decryptE2EEMessage(
  encString: string,
  myPrivKeys: CryptoKey | CryptoKey[]
): Promise<string> {
  if (!encString.startsWith('ENC:')) return encString;

  const keyList = Array.isArray(myPrivKeys) ? myPrivKeys : [myPrivKeys];
  if (keyList.length === 0) return E2EE_UNDECRYPTABLE_MARKER;

  try {
    const jsonStr = encString.slice(4);
    const payload = JSON.parse(jsonStr) as {
      v?: number;
      iv?: string;
      ct?: string;
      eks?: string[];
    };

    if (!payload?.iv || !payload?.ct || !Array.isArray(payload?.eks)) {
      return E2EE_UNDECRYPTABLE_MARKER;
    }

    const iv = base64ToBytes(payload.iv);
    const ct = base64ToBytes(payload.ct);

    let aesKey: CryptoKey | null = null;
    for (const privKey of keyList) {
      for (const ekBase64 of payload.eks) {
        try {
          const ekBuf = base64ToBytes(ekBase64);
          const rawAes = await window.crypto.subtle.decrypt(
            { name: 'RSA-OAEP' },
            privKey,
            ekBuf
          );
          aesKey = await window.crypto.subtle.importKey(
            'raw',
            rawAes,
            { name: 'AES-GCM', length: 256 },
            true,
            ['decrypt']
          );
          break;
        } catch {
          // try next wrapped key or next key in ring
        }
      }
      if (aesKey) break;
    }

    if (!aesKey) {
      return E2EE_UNDECRYPTABLE_MARKER;
    }

    const decryptedBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      ct
    );

    return new TextDecoder().decode(decryptedBuf);
  } catch (err) {
    console.error('E2EE decryption error:', err);
    return E2EE_UNDECRYPTABLE_MARKER;
  }
}
