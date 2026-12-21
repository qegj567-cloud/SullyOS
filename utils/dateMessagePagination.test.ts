import { describe, expect, it, vi } from 'vitest';
import { DB } from './db';

describe('见面历史游标分页', () => {
  it('跨场次和旧记录按 50 条读取，排除聊天、群聊与其他角色，游标删除后仍能续读', async () => {
    const charId = 'date-paging';
    const ids: number[] = [];
    for (let i = 0; i < 121; i++) {
      ids.push(await DB.saveMessage({ charId, role: 'assistant', type: 'text', content: String(i),
        metadata: { source: 'date', ...(i >= 30 ? { dateEncounterId: i < 80 ? 'old' : 'new' } : {}) } }));
      if (i % 10 === 0) {
        await DB.saveMessage({ charId, role: 'user', type: 'text', content: '普通聊天' });
        await DB.saveMessage({ charId, groupId: 'group', role: 'user', type: 'text', content: '群聊', metadata: { source: 'date' } });
      }
    }
    await DB.saveMessage({ charId: 'someone-else', role: 'user', type: 'text', content: '另一人', metadata: { source: 'date' } });
    const latest = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 51);
    expect(latest.map(row => row.id)).toEqual(ids.slice(-51));
    const first = latest.slice(-50)[0].id;
    await DB.deleteMessage(first);
    const older = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 51, first);
    expect(older.map(row => row.id)).toEqual(ids.slice(20, 71));
    const oldest = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 51, older.slice(-50)[0].id);
    expect(oldest.map(row => row.id)).toEqual(ids.slice(0, 21));
    expect(await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 51, ids[0])).toEqual([]);
  });

  it('只沿 [charId, source] 索引走，结果与「整段聊天按来源筛」一致', async () => {
    const charId = 'date-index';
    const sources = ['date', undefined, 'call', 'date', 'date'];
    for (let i = 0; i < 60; i++) {
      const source = sources[i % sources.length];
      await DB.saveMessage({ charId, role: i % 2 ? 'user' : 'assistant', type: 'text', content: `m${i}`,
        ...(i % 13 === 0 ? { groupId: 'group' } : {}), ...(source ? { metadata: { source } } : {}) });
    }
    const all = await DB.getMessagesByCharId(charId, true);
    // 旧做法的语义：该角色私聊里来源是 date 的消息，按 id 升序
    const expected = all.filter(m => !m.groupId && m.metadata?.source === 'date').map(m => m.id);

    const openCursor = vi.spyOn(IDBIndex.prototype, 'openCursor');
    const everything = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', Number.MAX_SAFE_INTEGER);
    expect(openCursor.mock.contexts.map(index => (index as IDBIndex).name)).toEqual(['charId_source']);
    openCursor.mockRestore();
    expect(everything.map(m => m.id)).toEqual(expected);
    expect(everything.every(m => !m.groupId)).toBe(true);

    for (const limit of [1, 5, 17]) {
      expect((await DB.getRecentMessagesByCharIdAndSource(charId, 'date', limit)).map(m => m.id)).toEqual(expected.slice(-limit));
      for (const beforeId of [expected[10], expected[10] + 1, expected[expected.length - 1] + 100]) {
        const older = expected.filter(id => id < beforeId);
        expect((await DB.getRecentMessagesByCharIdAndSource(charId, 'date', limit, beforeId)).map(m => m.id)).toEqual(older.slice(-limit));
      }
    }
  });
});
