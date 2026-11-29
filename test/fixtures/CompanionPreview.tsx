import React, { useState } from 'react';
import { CompanionSurface, type CompanionSurfaceProps } from '../../apps/CompanionApp';
import type { APIConfig, Message } from '../../types';
import type { CompanionArchive } from '../../utils/companion/archive';

// Keep the two preview pages consistent across reloads. Only boolean demo preferences go to storage.
const key = 'fixture.companion.call-preferences';
const names = ['companionQuickReply', 'companionBargeIn', 'companionKeepAwake', 'companionContinueAway'] as const;
function switches(value: Partial<APIConfig>): Partial<APIConfig> {
  return Object.fromEntries(names.filter(name => typeof value?.[name] === 'boolean').map(name => [name, value[name]]));
}

export function CompanionPreview(props: CompanionSurfaceProps) {
  const [archive] = useState<CompanionArchive>(() => {
    const at = Date.now() - 3_600_000;
    const metadata = { source: 'companion', companionSessionId: 'sample-outing' };
    const rows = new Map<number, Message>([
      [1, { id: 1, charId: 'fixture', role: 'user', type: 'text', timestamp: at, content: '看，书店的灯亮了。', metadata }],
      [2, { id: 2, charId: 'fixture', role: 'assistant', type: 'text', timestamp: at + 1200, content: '我们走近一点，看看橱窗里的那本书。', metadata }],
    ]);
    let next = 2;
    const ids = new Map<string, number>();
    return {
      list: async (charId, sessionId) => [...rows.values()].filter(row => row.charId === charId && (!sessionId || row.metadata.companionSessionId === sessionId)),
      save: async (key, row) => {
        const existing = ids.get(key); if (existing !== undefined) return existing;
        const id = ++next; ids.set(key, id); rows.set(id, { ...row, id }); return id;
      },
      update: async (id, content) => { const row = rows.get(id); if (row) rows.set(id, { ...row, content }); },
      remove: async selection => { selection.forEach(id => rows.delete(id)); },
    };
  });
  const [config, setConfig] = useState<Partial<APIConfig>>(() => {
    try { return switches(JSON.parse(localStorage.getItem(key) || '{}')); } catch { return {}; }
  });
  const save = (patch: Partial<APIConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    try { localStorage.setItem(key, JSON.stringify(switches(next))); } catch { /* private-mode preview */ }
  };
  return <CompanionSurface {...props} archive={archive} api={{ ...props.api, ...config }} saveServiceConfig={save}
    saveQuickReply={enabled => save({ companionQuickReply: enabled })}
    saveBargeIn={enabled => save({ companionBargeIn: enabled })}/>;
}
