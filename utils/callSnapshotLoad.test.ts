import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DB } from './db';
import { findExpiredCallSnapshots, loadCallMessages } from './callSnapshotRetention';

// 通话每轮都要淘汰旧快照。按索引只取通话消息，结果必须和原来「读全部私聊再筛」一模一样。

const CHAR = 'call-load-char';
const SESSION = 'call-load-session';

const seed = async () => {
  for (let i = 1; i <= 6; i += 1) {
    await DB.saveMessage({
      charId: CHAR, role: 'user', type: 'text', content: `turn-${i}`, timestamp: 1_000 + i,
      metadata: { source: 'call', callSessionId: SESSION, cameraSnapshotRef: `blobref:snap-${i}` },
    });
    await DB.saveMessage({
      charId: CHAR, role: 'assistant', type: 'text', content: `reply-${i}`, timestamp: 1_000 + i,
      metadata: { source: 'call', callSessionId: SESSION },
    });
  }
  // 别的会话、私聊、群聊、别的角色：都不该影响结果
  await DB.saveMessage({
    charId: CHAR, role: 'user', type: 'text', content: 'old-call', timestamp: 500,
    metadata: { source: 'call', callSessionId: 'other-session', cameraSnapshotRef: 'blobref:old' },
  });
  await DB.saveMessage({ charId: CHAR, role: 'user', type: 'text', content: 'chat', timestamp: 2_000 });
  await DB.saveMessage({
    charId: CHAR, role: 'user', type: 'text', content: 'group', timestamp: 2_001, groupId: 'g1',
    metadata: { source: 'call', callSessionId: SESSION, cameraSnapshotRef: 'blobref:group' },
  } as any);
  await DB.saveMessage({
    charId: 'someone-else', role: 'user', type: 'text', content: 'x', timestamp: 2_002,
    metadata: { source: 'call', callSessionId: SESSION, cameraSnapshotRef: 'blobref:else' },
  });
};

describe('通话快照淘汰的取数', () => {
  it('按索引取到的淘汰结果与读全部私聊一致', async () => {
    await seed();
    const viaIndex = findExpiredCallSnapshots(await loadCallMessages(CHAR), SESSION);
    const viaFullRead = findExpiredCallSnapshots(await DB.getMessagesByCharId(CHAR, true), SESSION);
    expect(viaIndex).toEqual(viaFullRead);
    expect(viaIndex.map(item => item.ref)).toEqual(['blobref:snap-3', 'blobref:snap-2', 'blobref:snap-1']);
    expect((await loadCallMessages(CHAR)).every(message => message.metadata?.source === 'call' && !message.groupId)).toBe(true);
  });

  it('通话每轮淘汰快照时不再整段读取私聊', () => {
    const source = readFileSync(path.resolve(__dirname, '../apps/CallApp.tsx'), 'utf8');
    const start = source.indexOf('const pruneCallSnapshots = async');
    const body = source.slice(start, source.indexOf('const resetCurrentCall', start));
    expect(body).toContain('loadCallMessages(charId)');
    expect(body).not.toContain('getMessagesByCharId');
  });
});
