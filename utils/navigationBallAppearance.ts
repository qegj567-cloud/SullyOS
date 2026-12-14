import { useSyncExternalStore } from 'react';
import { NAV_APPEARANCE_KEY } from './floatingSettings';

export type NavigationBallAppearance = { color?: string; image?: string };
const DEFAULT: NavigationBallAppearance = {};
const listeners = new Set<() => void>();
let cached: NavigationBallAppearance | undefined;

// Only accept a bounded, locally encoded thumbnail. Never load URLs from storage.
export function isBallThumbnail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 * 1024
    && /^data:image\/(?:webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export function readNavigationBallAppearance(): NavigationBallAppearance {
  try {
    const value = JSON.parse(localStorage.getItem(NAV_APPEARANCE_KEY) || 'null');
    const color = typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : undefined;
    const image = isBallThumbnail(value?.image) ? value.image : undefined;
    return color || image ? { color, image } : DEFAULT;
  } catch { return DEFAULT; }
}

function refresh() {
  cached = undefined;
  listeners.forEach(notify => notify());
}
function onStorage(event: StorageEvent) {
  if (event.key === NAV_APPEARANCE_KEY || event.key === null) refresh();
}
function subscribe(notify: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.removeEventListener('storage', onStorage);
      cached = undefined;
    }
  };
}
function snapshot() { return cached ??= readNavigationBallAppearance(); }
export function useNavigationBallAppearance() { return useSyncExternalStore(subscribe, snapshot, () => DEFAULT); }

export function saveNavigationBallAppearance(next: NavigationBallAppearance) {
  try {
    if (next.color || next.image) localStorage.setItem(NAV_APPEARANCE_KEY, JSON.stringify(next));
    else localStorage.removeItem(NAV_APPEARANCE_KEY);
  } catch { return false; }
  refresh();
  return true;
}
