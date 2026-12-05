import { isNativeCapacitor } from './capacitor';

const DEFAULT_NATIVE_API_BASE =
  'https://ais-pre-tdol5f3xytqnpgxadgcqm5-900649598808.asia-southeast1.run.app';

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (isNativeCapacitor()) {
    return DEFAULT_NATIVE_API_BASE;
  }
  return '';
}

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
