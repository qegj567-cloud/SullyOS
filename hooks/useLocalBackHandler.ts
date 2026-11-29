import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { registerLocalBackHandler } from '../utils/localBackHandlers';

export const LocalBackLayerOffset = createContext(0);

/** Keep registration stable as a panel's state changes; remove it when the panel closes. */
export function useLocalBackHandler(handler: () => boolean, layer: number, enabled = true) {
  const offset = useContext(LocalBackLayerOffset);
  const latest = useRef(handler);
  useLayoutEffect(() => { latest.current = handler; });
  useLayoutEffect(() => {
    if (enabled) return registerLocalBackHandler(() => latest.current(), offset + layer);
  }, [layer, enabled, offset]);
}
