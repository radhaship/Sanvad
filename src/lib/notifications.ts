import { App as CapacitorApp } from '@capacitor/app';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
  type Messaging,
} from 'firebase/messaging';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { buildApiUrl } from './apiBase';
import { isNativeCapacitor } from './capacitor';
import { auth, db, firebaseApp, handleFirestoreError, OperationType } from './firebase';
import { sanitizeChatPreviewText } from './validation';

const SOUND_KEY = 'sanvad_sound_alerts';
const TYPING_SOUND_KEY = 'sanvad_typing_sound';
const SEND_SOUND_KEY = 'sanvad_send_sound';
const PUSH_KEY = 'sanvad_push_alerts';
const FCM_TOKEN_CACHE_PREFIX = 'sanvad_fcm_token_';
const PUSH_BANNER_DISMISSED_PREFIX = 'sanvad_push_banner_dismissed_';
const ANDROID_PUSH_CHANNEL_ID = 'sanvad_messages';

let audioCtx: AudioContext | null = null;
let cachedMessaging: Messaging | null = null;
let cachedNativePermission: NotificationPermissionState = 'default';
let nativeListenersInitialized = false;
let nativeChannelCreated = false;
let pendingNativeOpenChatId: string | null = null;
let activeNativeForegroundHandler: ((notification: PushNotificationSchema) => void) | null = null;
let activeNativeTapHandler: ((chatId: string) => void) | null = null;
let activeRegistrationUid: string | null = null;
let registrationResolvers: Array<(token: string | null, errorMsg?: string) => void> = [];

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export interface FcmSyncResult {
  ok: boolean;
  token: string | null;
  reason?:
    | 'unsupported'
    | 'permission-denied'
    | 'missing-vapid'
    | 'sw-unavailable'
    | 'error';
  message?: string;
}

function mapCapacitorPermission(receive?: string): NotificationPermissionState {
  if (receive === 'granted') return 'granted';
  if (receive === 'denied') return 'denied';
  return 'default';
}

export async function syncNativeNotificationPermission(): Promise<NotificationPermissionState> {
  if (!isNativeCapacitor()) {
    return getNotificationPermission();
  }
  try {
    const status = await PushNotifications.checkPermissions();
    cachedNativePermission = mapCapacitorPermission(status.receive);
    return cachedNativePermission;
  } catch {
    return 'unsupported';
  }
}

export function getNotificationPermission(): NotificationPermissionState {
  if (isNativeCapacitor()) {
    return cachedNativePermission;
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isPushMessagingSupported(): boolean {
  if (isNativeCapacitor()) {
    return true;
  }
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getSoundAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const val = localStorage.getItem(SOUND_KEY);
  return val === null ? true : val === 'true';
}

export function setSoundAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SOUND_KEY, enabled ? 'true' : 'false');
}

export function getSendSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const val = localStorage.getItem(SEND_SOUND_KEY);
  return val === null ? true : val === 'true';
}

export function setSendSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SEND_SOUND_KEY, enabled ? 'true' : 'false');
}

export function getTypingSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const val = localStorage.getItem(TYPING_SOUND_KEY);
  return val === null ? true : val === 'true';
}

export function setTypingSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TYPING_SOUND_KEY, enabled ? 'true' : 'false');
}

export function getPushAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  const val = localStorage.getItem(PUSH_KEY);
  if (val !== null) return val === 'true';
  return getNotificationPermission() === 'granted';
}

export function setPushAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(PUSH_KEY, enabled ? 'true' : 'false');
}

export function getCachedDeviceFcmToken(uid: string): string | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    return localStorage.getItem(`${FCM_TOKEN_CACHE_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

function setCachedDeviceFcmToken(uid: string, token: string | null): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = `${FCM_TOKEN_CACHE_PREFIX}${uid}`;
    if (token) {
      localStorage.setItem(key, token);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isPushPromptBannerDismissed(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    return localStorage.getItem(`${PUSH_BANNER_DISMISSED_PREFIX}${uid}`) === 'true';
  } catch {
    return false;
  }
}

export function dismissPushPromptBanner(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    localStorage.setItem(`${PUSH_BANNER_DISMISSED_PREFIX}${uid}`, 'true');
  } catch {
    // Ignore storage errors
  }
}

async function ensureAndroidNotificationChannel(): Promise<void> {
  if (!isNativeCapacitor() || nativeChannelCreated) return;
  nativeChannelCreated = true;
  try {
    await PushNotifications.createChannel({
      id: ANDROID_PUSH_CHANNEL_ID,
      name: 'Chat Messages & Calls',
      description: 'Real-time messages and call alerts from Sanvad',
      importance: 5,
      visibility: 1,
      sound: 'default',
      vibration: true,
      lights: true,
    });
  } catch {
    nativeChannelCreated = false;
  }
}

function extractChatIdFromDeepLink(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl);
    const queryChat = parsed.searchParams.get('chatId')?.trim();
    if (queryChat) return queryChat;
    const pathMatch = parsed.pathname.match(/\/chat\/([^/?#]+)/i);
    if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]).trim();
    if (parsed.host === 'chat') {
      const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (seg) return decodeURIComponent(seg).trim();
    }
    return '';
  } catch {
    return '';
  }
}

function dispatchDeepLinkChatId(chatId: string): void {
  const clean = chatId.trim();
  if (!clean) return;
  pendingNativeOpenChatId = clean;
  activeNativeTapHandler?.(clean);
  window.dispatchEvent(new CustomEvent('sanvad:open-chat', { detail: { chatId: clean } }));
}

function ensureNativePushListeners(): void {
  if (!isNativeCapacitor() || nativeListenersInitialized) return;
  nativeListenersInitialized = true;

  void PushNotifications.addListener('registration', (token: Token) => {
    const value = token?.value?.trim() || '';
    if (value && activeRegistrationUid && auth.currentUser?.uid === activeRegistrationUid) {
      void saveFcmTokenToUserProfile(activeRegistrationUid, value);
    }
    const resolvers = registrationResolvers.splice(0, registrationResolvers.length);
    for (const resolve of resolvers) {
      resolve(value || null);
    }
  });

  void PushNotifications.addListener('registrationError', (err) => {
    const detail =
      typeof err?.error === 'string' && err.error
        ? err.error
        : 'Android FCM registration failed. Ensure android/app/google-services.json is configured.';
    const resolvers = registrationResolvers.splice(0, registrationResolvers.length);
    for (const resolve of resolvers) {
      resolve(null, detail);
    }
  });

  void PushNotifications.addListener(
    'pushNotificationReceived',
    (notification: PushNotificationSchema) => {
      activeNativeForegroundHandler?.(notification);
    }
  );

  void PushNotifications.addListener(
    'pushNotificationActionPerformed',
    (action: ActionPerformed) => {
      const rawData = action?.notification?.data as Record<string, unknown> | undefined;
      const directChatId = typeof rawData?.chatId === 'string' ? rawData.chatId.trim() : '';
      const urlChatId =
        typeof rawData?.url === 'string' ? extractChatIdFromDeepLink(rawData.url) : '';
      const chatId = directChatId || urlChatId;
      if (chatId) {
        dispatchDeepLinkChatId(chatId);
      }
    }
  );

  void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
    const chatId = extractChatIdFromDeepLink(url);
    if (chatId) {
      dispatchDeepLinkChatId(chatId);
    }
  });

  void CapacitorApp.getLaunchUrl()
    .then((launch) => {
      if (launch?.url) {
        const chatId = extractChatIdFromDeepLink(launch.url);
        if (chatId) {
          dispatchDeepLinkChatId(chatId);
        }
      }
    })
    .catch(() => {
      // Ignore launch URL lookup failure
    });
}

export function consumePendingNativeOpenChatId(): string | null {
  const value = pendingNativeOpenChatId;
  pendingNativeOpenChatId = null;
  return value;
}

export function subscribeNativePushEvents(handlers: {
  onForeground?: (notification: PushNotificationSchema) => void;
  onTapChat?: (chatId: string) => void;
}): () => void {
  if (!isNativeCapacitor()) return () => {};
  ensureNativePushListeners();
  activeNativeForegroundHandler = handlers.onForeground || null;
  activeNativeTapHandler = handlers.onTapChat || null;
  return () => {
    if (activeNativeForegroundHandler === handlers.onForeground) {
      activeNativeForegroundHandler = null;
    }
    if (activeNativeTapHandler === handlers.onTapChat) {
      activeNativeTapHandler = null;
    }
  };
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativeCapacitor()) {
    try {
      const res = await PushNotifications.requestPermissions();
      cachedNativePermission = mapCapacitorPermission(res.receive);
      if (cachedNativePermission === 'granted') {
        setPushAlertsEnabled(true);
      }
      return cachedNativePermission;
    } catch {
      return cachedNativePermission;
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setPushAlertsEnabled(true);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

async function resolveFcmServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;

    if (existing) {
      const readyOrTimeout = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      if (readyOrTimeout?.active) return readyOrTimeout;
    }

    // Fallback when VitePWA service worker isn't registered (e.g. dev server)
    const registered = await navigator.serviceWorker.register('/sw-push.js', { scope: '/' });
    if (registered.active) return registered;

    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    return ready || registered;
  } catch {
    return null;
  }
}

async function getMessagingInstance(): Promise<Messaging | null> {
  try {
    const supported = await isSupported();
    if (!supported) return null;
    if (!cachedMessaging) {
      cachedMessaging = getMessaging(firebaseApp);
    }
    return cachedMessaging;
  } catch {
    return null;
  }
}

export async function saveFcmTokenToUserProfile(uid: string, token: string): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  const cleanToken = token.trim();
  if (cleanToken.length < 10 || cleanToken.length > 350) return;

  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;

  let existingTokens: string[] = [];
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as { fcmTokens?: unknown };
      if (Array.isArray(data.fcmTokens)) {
        existingTokens = data.fcmTokens.filter(
          (t): t is string =>
            typeof t === 'string' && t.length >= 10 && t.length <= 350 && t !== cleanToken
        );
      }
    }
  } catch {
    // Proceed with saving just this device's token
  }

  const merged = [cleanToken, ...existingTokens].slice(0, 10);

  try {
    await updateDoc(userRef, {
      fcmTokens: merged,
      fcmTokenUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setCachedDeviceFcmToken(uid, cleanToken);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeFcmTokenFromUserProfile(uid: string): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  const cached = getCachedDeviceFcmToken(uid);
  if (!cached) return;

  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as { fcmTokens?: unknown };
      const existing = Array.isArray(data.fcmTokens)
        ? data.fcmTokens.filter(
            (t): t is string => typeof t === 'string' && t.length >= 10 && t.length <= 350
          )
        : [];
      const remaining = existing.filter((t) => t !== cached);
      await updateDoc(userRef, {
        fcmTokens: remaining,
        fcmTokenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-critical cleanup
  } finally {
    setCachedDeviceFcmToken(uid, null);
  }
}

async function registerNativeAndroidFcmToken(uid: string): Promise<FcmSyncResult> {
  const perm = await syncNativeNotificationPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      token: null,
      reason: 'permission-denied',
      message: 'Android notification permission is not granted yet.',
    };
  }

  activeRegistrationUid = uid;
  ensureNativePushListeners();
  await ensureAndroidNotificationChannel();

  return new Promise<FcmSyncResult>((resolve) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        token: null,
        reason: 'error',
        message:
          'FCM token timed out. Make sure android/app/google-services.json was included in your APK build.',
      });
    }, 9000);

    registrationResolvers.push((token, errorMsg) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (token) {
        void saveFcmTokenToUserProfile(uid, token);
        resolve({ ok: true, token });
      } else {
        resolve({
          ok: false,
          token: null,
          reason: 'error',
          message:
            errorMsg ||
            'Could not register Android FCM token. Check android/app/google-services.json.',
        });
      }
    });

    void PushNotifications.register().catch((err) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve({
        ok: false,
        token: null,
        reason: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Android Push registration requires google-services.json in the APK.',
      });
    });
  });
}

export async function registerFcmDeviceToken(uid: string): Promise<FcmSyncResult> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    return { ok: false, token: null, reason: 'error', message: 'Sign in required.' };
  }
  if (isNativeCapacitor()) {
    return registerNativeAndroidFcmToken(uid);
  }
  if (!isPushMessagingSupported()) {
    return {
      ok: false,
      token: null,
      reason: 'unsupported',
      message: 'Web Push is not supported in this browser.',
    };
  }
  if (Notification.permission !== 'granted') {
    return {
      ok: false,
      token: null,
      reason: 'permission-denied',
      message: 'Notification permission is not granted yet.',
    };
  }

  const messaging = await getMessagingInstance();
  if (!messaging) {
    return {
      ok: false,
      token: null,
      reason: 'unsupported',
      message: 'Firebase Cloud Messaging is not supported in this browser context.',
    };
  }

  const swReg = await resolveFcmServiceWorkerRegistration();
  if (!swReg) {
    return {
      ok: false,
      token: null,
      reason: 'sw-unavailable',
      message: 'Push service worker could not register in this preview window.',
    };
  }

  const vapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();

  try {
    const token = await getToken(messaging, {
      ...(vapidKey ? { vapidKey } : {}),
      serviceWorkerRegistration: swReg,
    });

    if (!token) {
      return {
        ok: false,
        token: null,
        reason: vapidKey ? 'error' : 'missing-vapid',
        message: vapidKey
          ? 'Could not obtain FCM registration token.'
          : 'Notifications active! Add VITE_FIREBASE_VAPID_KEY to sync Web Push FCM tokens.',
      };
    }

    await saveFcmTokenToUserProfile(uid, token);
    return { ok: true, token };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    if (!vapidKey || errMsg.toLowerCase().includes('vapid') || errMsg.includes('messaging/')) {
      return {
        ok: false,
        token: null,
        reason: vapidKey ? 'error' : 'missing-vapid',
        message: vapidKey
          ? `FCM sync failed: ${errMsg}`
          : 'Browser alerts are enabled! Add VITE_FIREBASE_VAPID_KEY in .env to issue closed-app FCM tokens.',
      };
    }
    return {
      ok: false,
      token: null,
      reason: 'error',
      message: errMsg || 'Failed to register FCM token.',
    };
  }
}

export async function enableAndRegisterFcmNotifications(
  uid: string
): Promise<{ permission: NotificationPermissionState } & FcmSyncResult> {
  const permission = await requestBrowserNotificationPermission();
  if (permission !== 'granted') {
    return {
      permission,
      ok: false,
      token: null,
      reason: permission === 'unsupported' ? 'unsupported' : 'permission-denied',
      message:
        permission === 'denied'
          ? isNativeCapacitor()
            ? 'Notifications blocked. Allow notifications in Android Settings > Apps > Sanvad.'
            : 'Notifications blocked in browser settings. Allow notifications via the site lock icon.'
          : permission === 'unsupported'
          ? 'Notifications are not supported on this device.'
          : 'Notification permission was dismissed.',
    };
  }

  setPushAlertsEnabled(true);
  const syncRes = await registerFcmDeviceToken(uid);
  return { permission, ...syncRes };
}

export async function notifyChatMembersViaFcm(params: {
  chatId: string;
  title: string;
  body: string;
  senderAvatar?: string;
  callType?: 'audio' | 'video' | 'screen';
}): Promise<void> {
  try {
    const current = auth.currentUser;
    if (!current || !params.chatId) return;
    const idToken = await current.getIdToken();
    if (!idToken) return;

    const safeAvatar =
      params.senderAvatar &&
      params.senderAvatar.startsWith('https://') &&
      params.senderAvatar.length <= 400
        ? params.senderAvatar
        : undefined;

    await fetch(buildApiUrl('/api/push/send'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        chatId: params.chatId,
        title: params.title,
        body: sanitizeChatPreviewText(params.body, params.callType ? 'meet' : 'text') || 'New message',
        ...(safeAvatar ? { senderAvatar: safeAvatar } : {}),
        ...(params.callType ? { callType: params.callType } : {}),
      }),
    });
  } catch {
    // Non-blocking push delivery; never interrupt message sending
  }
}

export function subscribeForegroundFcmMessages(
  onPayload: (payload: MessagePayload) => void
): () => void {
  if (isNativeCapacitor()) {
    return () => {};
  }
  let cancelled = false;
  let unsubscribe: (() => void) | null = null;

  void getMessagingInstance().then((messaging) => {
    if (cancelled || !messaging) return;
    unsubscribe = onMessage(messaging, (payload) => {
      onPayload(payload);
    });
  });

  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

export function syncActiveChatToServiceWorker(chatId: string | null, visible: boolean): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const payload = { type: 'SANVAD_ACTIVE_CHAT', chatId, visible };
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage(payload);
    return;
  }
  void navigator.serviceWorker.getRegistration().then((reg) => {
    reg?.active?.postMessage(payload);
  });
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined' || !getSoundAlertsEnabled()) return;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(660, 0, 0.14);
    playTone(880, 0.09, 0.18);
  } catch {
    // Ignore audio context autoplay blocks silently
  }
}

export function playSendMessageSound(): void {
  if (typeof window === 'undefined' || !getSendSoundEnabled()) return;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;

    // Short crisp upward pop (~75ms)
    const popOsc = audioCtx.createOscillator();
    const popGain = audioCtx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(520, now);
    popOsc.frequency.exponentialRampToValueAtTime(980, now + 0.065);
    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.exponentialRampToValueAtTime(0.065, now + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    popOsc.connect(popGain);
    popGain.connect(audioCtx.destination);
    popOsc.start(now);
    popOsc.stop(now + 0.085);

    // Subtle crisp overtone snap (~35ms)
    const snapOsc = audioCtx.createOscillator();
    const snapGain = audioCtx.createGain();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(1320, now);
    snapOsc.frequency.exponentialRampToValueAtTime(1760, now + 0.032);
    snapGain.gain.setValueAtTime(0.0001, now);
    snapGain.gain.exponentialRampToValueAtTime(0.022, now + 0.005);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    snapOsc.connect(snapGain);
    snapGain.connect(audioCtx.destination);
    snapOsc.start(now);
    snapOsc.stop(now + 0.045);
  } catch {
    // Ignore audio context autoplay blocks silently
  }
}

export function playTypingStartedSound(): void {
  if (typeof window === 'undefined' || !getTypingSoundEnabled()) return;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const playSoftTap = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + startOffset + duration);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };

    // Subtle soft two-tap bubble cue (~72ms total)
    playSoftTap(380, 0, 0.028, 0.028);
    playSoftTap(510, 0.036, 0.036, 0.034);
  } catch {
    // Ignore audio context autoplay blocks silently
  }
}

function resolveNotificationIcon(icon?: string): string {
  if (!icon || typeof icon !== 'string') return '/pwa-192x192.png';
  const trimmed = icon.trim();
  if (
    (trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/') ||
      trimmed.startsWith('data:image/')) &&
    trimmed.length < 65000
  ) {
    return trimmed;
  }
  return '/pwa-192x192.png';
}

export async function showMessagePushNotification(params: {
  title: string;
  body: string;
  chatId?: string;
  tag?: string;
  icon?: string;
}): Promise<void> {
  if (isNativeCapacitor()) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted' || !getPushAlertsEnabled()) return;

  const { title, chatId, tag } = params;
  const body = sanitizeChatPreviewText(params.body, 'text') || 'New message';
  const resolvedIcon = resolveNotificationIcon(params.icon);
  const deepUrl = chatId ? `/?chatId=${encodeURIComponent(chatId)}` : '/';

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: resolvedIcon,
          badge: '/pwa-192x192.png',
          tag: tag || chatId || 'sanvad-message',
          data: { chatId, url: deepUrl },
        });
        return;
      }
    }

    const notif = new Notification(title, {
      body,
      icon: resolvedIcon,
      tag: tag || chatId || 'sanvad-message',
    });
    notif.onclick = () => {
      window.focus();
      if (chatId) {
        window.dispatchEvent(new CustomEvent('sanvad:open-chat', { detail: { chatId } }));
      }
      notif.close();
    };
  } catch {
    // Notification blocked or unsupported in current context
  }
}
