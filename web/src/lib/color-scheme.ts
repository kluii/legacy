export type Scheme = 'dark' | 'light' | 'system';
export type AppliedTheme = 'dark' | 'light';

const STORAGE_KEY = 'klui-theme';
const MEDIA_QUERY = '(prefers-color-scheme: dark)';
const META_COLORS: Record<AppliedTheme, string> = {
  dark: '#' + '0a0a0a',
  light: '#' + 'fafaf9',
};

let systemMedia: MediaQueryList | null = null;
let systemListener: (() => void) | null = null;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? (typeof window === 'undefined' ? null : window.localStorage);
  } catch {
    return null;
  }
}

export function getScheme(): Scheme {
  const stored = storage()?.getItem(STORAGE_KEY);
  if (stored === 'dark' || stored === 'light' || stored === 'system') return stored;
  return 'dark';
}

export function setScheme(scheme: Scheme): void {
  try {
    storage()?.setItem(STORAGE_KEY, scheme);
  } catch {
    // Storage can be unavailable in private or sandboxed contexts.
  }
}

export function appliedTheme(scheme: Scheme): AppliedTheme {
  if (scheme === 'dark' || scheme === 'light') return scheme;
  if (typeof globalThis.matchMedia !== 'function') return 'dark';
  return globalThis.matchMedia(MEDIA_QUERY).matches ? 'dark' : 'light';
}

function paint(theme: AppliedTheme): void {
  document.documentElement.dataset.theme = theme;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = META_COLORS[theme];
}

function stopFollowingSystem(): void {
  if (systemMedia && systemListener) systemMedia.removeEventListener('change', systemListener);
  systemMedia = null;
  systemListener = null;
}

export function applyTheme(scheme: Scheme): void {
  if (typeof document === 'undefined') return;
  paint(appliedTheme(scheme));
  stopFollowingSystem();
  if (scheme !== 'system' || typeof globalThis.matchMedia !== 'function') return;
  systemMedia = globalThis.matchMedia(MEDIA_QUERY);
  systemListener = () => paint(appliedTheme('system'));
  systemMedia.addEventListener('change', systemListener);
}
