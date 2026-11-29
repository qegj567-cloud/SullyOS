import type { Message } from '../../types';
import { DB } from '../db';
import type { CompanionLine } from './session';
import type { CompanionObservation } from './vision';

export interface CompanionArchive {
  list(charId: string, sessionId?: string): Promise<Message[]>;
  save(key: string, row: Omit<Message, 'id'>): Promise<number>;
  update(id: number, text: string): Promise<void>;
  remove(ids: number[]): Promise<void>;
}

export const companionArchive: CompanionArchive = {
  list: (id, sessionId) => DB.getCompanionMessages(id, sessionId),
  save: (key, row) => DB.saveMessageOnce(key, row),
  update: (id, text) => DB.updateMessage(id, text),
  remove: ids => DB.deleteMessages(ids),
};

export const clipClock = (at: number) => new Date(at).toLocaleTimeString('zh-CN', { hour12: false });

export function outingWriter(charId: string, sessionId: string, store = companionArchive) {
  const metadata = { source: 'companion', companionSessionId: sessionId };
  const key = 'companion:' + sessionId + ':';
  return {
    async line(line: CompanionLine) {
      if (line.dbId !== undefined) {
        await store.update(line.dbId, line.heard);
        return line.dbId;
      }
      return store.save(key + line.id, { charId, role: line.role, type: 'text', timestamp: line.at, content: line.heard,
        metadata: { ...metadata, ...(line.phase && { phase: line.phase }), ...(line.cameraTimes && { cameraTimes: line.cameraTimes }) } });
    },
    summary(clip: CompanionObservation) {
      return store.save(key + 'video:' + clip.from + ':' + clip.to, {
        charId, role: 'system', type: 'text', timestamp: clip.from,
        content: '【同行视频摘要 · ' + clipClock(clip.from) + '–' + clipClock(clip.to) + '】\n' + clip.text,
        metadata: { ...metadata, companionKind: 'video', clipFrom: clip.from, clipTo: clip.to },
      });
    },
  };
}
