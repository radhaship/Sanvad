import { cert, getApp, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import fs from 'node:fs';
import path from 'node:path';

interface AppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const DEFAULT_PROJECT_ID = 'gen-lang-client-0772664257';
const DEFAULT_DATABASE_ID = 'ai-studio-86fa5f39-7d55-469f-aeff-7adb35608518';

function loadFirebaseAppletConfig(): { projectId: string; databaseId: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as AppletConfig;
      return {
        projectId: parsed.projectId?.trim() || DEFAULT_PROJECT_ID,
        databaseId: parsed.firestoreDatabaseId?.trim() || DEFAULT_DATABASE_ID,
      };
    }
  } catch {
    // Fallback cleanly in serverless bundles where cwd files aren't copied
  }
  return {
    projectId: DEFAULT_PROJECT_ID,
    databaseId: DEFAULT_DATABASE_ID,
  };
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const projectId =
      typeof parsed.project_id === 'string'
        ? parsed.project_id
        : typeof parsed.projectId === 'string'
        ? parsed.projectId
        : undefined;
    const clientEmail =
      typeof parsed.client_email === 'string'
        ? parsed.client_email
        : typeof parsed.clientEmail === 'string'
        ? parsed.clientEmail
        : undefined;
    const rawPrivateKey =
      typeof parsed.private_key === 'string'
        ? parsed.private_key
        : typeof parsed.privateKey === 'string'
        ? parsed.privateKey
        : undefined;

    if (!projectId || !clientEmail || !rawPrivateKey) {
      throw new Error('Service account JSON is missing project_id, client_email, or private_key.');
    }

    return {
      projectId,
      clientEmail,
      privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
    };
  } catch (err) {
    throw new Error(
      `Invalid FIREBASE_SERVICE_ACCOUNT_JSON format: ${
        err instanceof Error ? err.message : 'Unable to parse JSON'
      }`
    );
  }
}

function getFirebaseAdmin(): { app: App; db: Firestore; hasExplicitCredential: boolean } {
  const { projectId, databaseId } = loadFirebaseAppletConfig();
  const serviceAccount = parseServiceAccountFromEnv();

  let app: App;
  if (getApps().length > 0) {
    app = getApp();
  } else if (serviceAccount) {
    app = initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.projectId || projectId,
    });
  } else {
    app = initializeApp({ projectId });
  }

  const db = getFirestore(app, databaseId);
  return {
    app,
    db,
    hasExplicitCredential: Boolean(serviceAccount),
  };
}

export interface SendPushInput {
  chatId?: unknown;
  title?: unknown;
  body?: unknown;
  senderAvatar?: unknown;
  callType?: unknown;
}

export interface SendPushResult {
  status: number;
  payload: Record<string, unknown>;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function sanitizeHttpsAvatar(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.startsWith('https://') && trimmed.length <= 400) {
    return trimmed;
  }
  return '';
}

export async function handleSendFcmPush(params: {
  authorizationHeader?: string;
  body: SendPushInput;
}): Promise<SendPushResult> {
  const authHeader = (params.authorizationHeader || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) {
    return {
      status: 401,
      payload: { error: 'Missing Authorization Bearer token.' },
    };
  }

  let adminContext: { app: App; db: Firestore; hasExplicitCredential: boolean };
  try {
    adminContext = getFirebaseAdmin();
  } catch (err) {
    return {
      status: 503,
      payload: {
        error: err instanceof Error ? err.message : 'Firebase Admin initialization failed.',
      },
    };
  }

  const { app, db, hasExplicitCredential } = adminContext;
  const idToken = match[1].trim();

  let callerUid = '';
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    callerUid = decoded.uid;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    const isCredentialIssue =
      !hasExplicitCredential &&
      (msg.includes('default credentials') ||
        msg.includes('credential') ||
        msg.includes('metadata'));
    if (isCredentialIssue) {
      return {
        status: 503,
        payload: {
          error:
            'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server yet.',
        },
      };
    }
    return {
      status: 401,
      payload: { error: 'Invalid or expired Firebase auth token.' },
    };
  }

  const chatId = typeof params.body?.chatId === 'string' ? params.body.chatId.trim() : '';
  if (!VALID_ID_RE.test(chatId)) {
    return { status: 400, payload: { error: 'Valid chatId is required.' } };
  }

  // Without explicit service account credentials in FIREBASE_SERVICE_ACCOUNT_JSON,
  // the server environment lacks IAM permissions to read Firestore/FCM for push dispatch.
  // Gracefully skip so message delivery and chat functionality are never interrupted.
  if (!hasExplicitCredential) {
    return {
      status: 200,
      payload: {
        ok: true,
        sent: 0,
        skipped: 'no_service_account',
        message: 'FCM push skipped: Server-side FIREBASE_SERVICE_ACCOUNT_JSON is not configured.',
      },
    };
  }

  const title = sanitizeText(params.body?.title, 64, 'Sanvad');
  const bodyText = sanitizeText(params.body?.body, 180, 'New message');
  const safeAvatar = sanitizeHttpsAvatar(params.body?.senderAvatar);
  const callType =
    params.body?.callType === 'audio' ||
    params.body?.callType === 'video' ||
    params.body?.callType === 'screen'
      ? params.body.callType
      : '';

  try {
    const chatSnap = await db.collection('chats').doc(chatId).get();
    if (!chatSnap.exists) {
      return { status: 404, payload: { error: 'Chat not found.' } };
    }

    const chatData = chatSnap.data() as { memberUids?: unknown } | undefined;
    const memberUids = Array.isArray(chatData?.memberUids)
      ? chatData.memberUids.filter((u): u is string => typeof u === 'string')
      : [];

    if (!memberUids.includes(callerUid)) {
      return {
        status: 403,
        payload: { error: 'You are not a member of this chat.' },
      };
    }

    const recipientUids = memberUids.filter(
      (uid) => uid && uid !== callerUid && uid !== 'baatcheet_ai_bot'
    );

    if (recipientUids.length === 0) {
      return { status: 200, payload: { ok: true, sent: 0, skipped: 'no-recipients' } };
    }

    const userRefs = recipientUids.slice(0, 50).map((uid) => db.collection('users').doc(uid));
    const userSnaps = await Promise.all(userRefs.map((ref) => ref.get()));

    const tokenOwnerPairs: Array<{ uid: string; token: string }> = [];
    const seenTokens = new Set<string>();

    for (const snap of userSnaps) {
      if (!snap.exists) continue;
      const data = snap.data() as {
        fcmTokens?: unknown;
        mutedChatIds?: unknown;
        blockedUids?: unknown;
      };
      const muted = Array.isArray(data.mutedChatIds) ? data.mutedChatIds : [];
      const blocked = Array.isArray(data.blockedUids) ? data.blockedUids : [];
      if (muted.includes(chatId) || blocked.includes(callerUid)) {
        continue;
      }

      const tokens = Array.isArray(data.fcmTokens) ? data.fcmTokens : [];
      for (const rawToken of tokens) {
        if (typeof rawToken !== 'string') continue;
        const token = rawToken.trim();
        if (token.length < 10 || token.length > 350 || seenTokens.has(token)) continue;
        seenTokens.add(token);
        tokenOwnerPairs.push({ uid: snap.id, token });
      }
    }

    if (tokenOwnerPairs.length === 0) {
      return { status: 200, payload: { ok: true, sent: 0, skipped: 'no-tokens' } };
    }

    const messaging = getMessaging(app);
    let successCount = 0;
    let failureCount = 0;
    const staleTokensByUid = new Map<string, string[]>();

    for (let i = 0; i < tokenOwnerPairs.length; i += 500) {
      const chunk = tokenOwnerPairs.slice(i, i + 500);
      const response = await messaging.sendEachForMulticast({
        tokens: chunk.map((item) => item.token),
        notification: {
          title,
          body: bodyText,
        },
        data: {
          chatId,
          senderName: title,
          body: bodyText,
          messagePreview: bodyText,
          ...(safeAvatar ? { senderAvatar: safeAvatar } : {}),
          ...(callType ? { callType } : {}),
          url: `/?chatId=${encodeURIComponent(chatId)}`,
          tag: callType ? `sanvad-call-${chatId}` : `sanvad-chat-${chatId}`,
        },
        android: {
          priority: 'high',
          notification: {
            channelId: 'sanvad_messages',
            sound: 'default',
            tag: callType ? `sanvad-call-${chatId}` : `sanvad-chat-${chatId}`,
          },
        },
        webpush: {
          headers: {
            Urgency: 'high',
          },
          fcmOptions: {
            link: `/?chatId=${encodeURIComponent(chatId)}`,
          },
        },
      });

      successCount += response.successCount;
      failureCount += response.failureCount;

      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const code = resp.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            const pair = chunk[idx];
            const existing = staleTokensByUid.get(pair.uid) || [];
            existing.push(pair.token);
            staleTokensByUid.set(pair.uid, existing);
          }
        }
      });
    }

    if (staleTokensByUid.size > 0) {
      await Promise.all(
        Array.from(staleTokensByUid.entries()).map(([uid, staleTokens]) =>
          db
            .collection('users')
            .doc(uid)
            .update({
              fcmTokens: FieldValue.arrayRemove(...staleTokens),
            })
            .catch(() => {})
        )
      );
    }

    return {
      status: 200,
      payload: {
        ok: true,
        sent: successCount,
        failed: failureCount,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to send FCM notification.';
    console.warn('FCM push dispatch skipped:', message.slice(0, 200));
    return {
      status: 200,
      payload: {
        ok: false,
        skipped: 'send_failed',
        error: message.slice(0, 160),
      },
    };
  }
}
