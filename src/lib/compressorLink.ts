export const SYSTEM_ADMIN_EMAIL = 'radhajaiswal77599@gmail.com';

export const ENV_PHOTO_COMPRESSOR_URL = (
  import.meta.env.VITE_PHOTO_COMPRESSOR_URL || ''
).trim();

export function isSystemAdminEmail(email: string | null | undefined): boolean {
  return (email || '').trim().toLowerCase() === SYSTEM_ADMIN_EMAIL;
}

export function normalizeSafeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const result = parsed.toString();
    if (result.length > 500) return '';
    return result;
  } catch {
    return '';
  }
}

export function resolveSystemCompressorUrl(
  firestoreUrl?: string | null
): string {
  const fromFirestore = normalizeSafeHttpUrl(firestoreUrl || '');
  if (fromFirestore) return fromFirestore;
  return normalizeSafeHttpUrl(ENV_PHOTO_COMPRESSOR_URL);
}
