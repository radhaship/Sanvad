export const PREFS_CHANGED_EVENT = 'sanvad:preferences-changed';
export const AUTO_ARCHIVE_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000;

const DATA_SAVER_KEY = 'sanvad_data_saver_enabled';
const autoArchiveKey = (uid: string) => `sanvad_auto_archive_${uid}`;
const autoArchiveExemptKey = (uid: string) => `sanvad_auto_archive_exempt_${uid}`;

function emitPrefsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PREFS_CHANGED_EVENT));
  }
}

export function getDataSaverEnabled(): boolean {
  try {
    return localStorage.getItem(DATA_SAVER_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDataSaverEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(DATA_SAVER_KEY, enabled ? 'true' : 'false');
    emitPrefsChanged();
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function getAutoArchiveEnabled(uid: string): boolean {
  if (!uid) return true;
  try {
    const raw = localStorage.getItem(autoArchiveKey(uid));
    if (raw === null) return true; // Enabled by default
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoArchiveEnabled(uid: string, enabled: boolean): void {
  if (!uid) return;
  try {
    localStorage.setItem(autoArchiveKey(uid), enabled ? 'true' : 'false');
    emitPrefsChanged();
  } catch {
    // Ignore storage errors
  }
}

export function getAutoArchiveExemptMap(uid: string): Record<string, number> {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(autoArchiveExemptKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [chatId, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && now - ts < AUTO_ARCHIVE_INACTIVITY_MS) {
        cleaned[chatId] = ts;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function markChatAutoArchiveExempt(uid: string, chatId: string): void {
  if (!uid || !chatId) return;
  try {
    const map = getAutoArchiveExemptMap(uid);
    map[chatId] = Date.now();
    localStorage.setItem(autoArchiveExemptKey(uid), JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function clearChatAutoArchiveExempt(uid: string, chatId: string): void {
  if (!uid || !chatId) return;
  try {
    const map = getAutoArchiveExemptMap(uid);
    if (chatId in map) {
      delete map[chatId];
      localStorage.setItem(autoArchiveExemptKey(uid), JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }
}
