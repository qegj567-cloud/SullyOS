import type { Message } from '../types';
import { openDB } from './db';
import { readLocalCursor } from './localRead';

export const CALL_SNAPSHOT_RETAINED_ROUNDS = 3;

export interface ExpiredCallSnapshot {
  messageId: number;
  ref: string;
}

/** 这一轮有过快照、图已经不在了：过期清掉的，或只恢复了文字备份、位置还空着等媒体备份补回的。 */
export const isCallSnapshotGone = (metadata: Message['metadata']): boolean =>
  metadata?.cameraSnapshotExpired === true || metadata?.cameraSnapshotRef === '';

/**
 * A video-call session keeps only its newest user snapshots. Older turns retain
 * a lightweight marker so the transcript can render `[图片]` without keeping
 * an ever-growing camera-image archive.
 */
export const findExpiredCallSnapshots = (
  messages: readonly Message[],
  sessionId: string,
  keep = CALL_SNAPSHOT_RETAINED_ROUNDS,
): ExpiredCallSnapshot[] => {
  const retainedCount = Math.max(0, Math.floor(keep));
  return messages
    .filter(message => (
      message.role === 'user'
      && message.metadata?.source === 'call'
      && String(message.metadata?.callSessionId || '') === sessionId
      && typeof message.metadata?.cameraSnapshotRef === 'string'
      && message.metadata.cameraSnapshotRef.length > 0
    ))
    .sort((a, b) => b.timestamp - a.timestamp || b.id - a.id)
    .slice(retainedCount)
    .map(message => ({
      messageId: message.id,
      ref: message.metadata.cameraSnapshotRef,
    }));
};

/**
 * 通话快照淘汰每轮都要跑，只需要这个角色的通话消息：走 [charId, metadata.source] 索引直取，
 * 不再每轮把整段私聊读进内存。结果与「读全部私聊（含已归档）再筛 source === 'call'」一致；
 * 老库没有这条索引时退回按角色扫描、逐条丢弃非通话消息。
 */
export const loadCallMessages = async (charId: string): Promise<Message[]> => {
  const db = await openDB();
  const indexed = db.transaction('messages', 'readonly').objectStore('messages').indexNames.contains('charId_source');
  return readLocalCursor<Message>(db, 'messages', {
    index: indexed ? 'charId_source' : 'charId',
    query: IDBKeyRange.only(indexed ? [charId, 'call'] : charId),
    accept: (message: Message) => !message.groupId && message.metadata?.source === 'call',
  });
};
