import { createContext, useContext, useEffect, useRef } from 'react';
import type { SettingsShortcutId } from './navigationShortcuts';

export const FloatingSettingsContext = createContext<{
  entry: SettingsShortcutId;
  close: () => void;
  open: (entry: SettingsShortcutId) => void;
} | null>(null);

export type SettingsFocusTarget = 'api' | 'vision' | 'voice' | 'video' | 'stt' | 'navigation' | 'location' | 'xhs' | 'amsg2' | 'support' | 'backup' | 'usage';
let pending: {target: SettingsFocusTarget; detail?: string} | null = null;
const listeners = new Map<SettingsFocusTarget, (detail?: string) => void>();

/** Works before Settings mounts and while it is already open, without reloading drafts. */
export function requestSettingsFocus(target: SettingsFocusTarget, detail?: string) {
  const listener = listeners.get(target);
  if (listener) { pending = null; listener(detail); }
  else pending = {target, detail};
}
export function useSettingsFocus(target: SettingsFocusTarget | undefined, onFocus: (detail?: string) => void) {
  const floating = useContext(FloatingSettingsContext);
  const latest = useRef(onFocus); latest.current = onFocus;
  useEffect(() => {
    if (!target || floating) return;
    const listener = (detail?: string) => latest.current(detail);
    listeners.set(target, listener);
    if (pending?.target === target) { const { detail } = pending; pending = null; listener(detail); }
    return () => { if (listeners.get(target) === listener) listeners.delete(target); };
  }, [target, floating]);
}
