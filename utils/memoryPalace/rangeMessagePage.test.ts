import { describe, expect, it } from 'vitest';
import { isVisibleChatMessage } from '../chatMessageVisibility';
import { DB, openDB } from '../db';
import { loadRangeMessageContents, loadRangeMessagePage } from './rangeMessagePage';

describe('手动总结按页读取', () => {
    // 翻页正确性和总条数无关，几千条足够；行数上到十万会让并发跑全量时超时。
    it('几千条记录只返回一页短预览，前后翻页没有重复或遗漏', async () => {
        const total = 5050;
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            const store = tx.objectStore('messages');
            for (let i = 0; i < total; i++) store.add({ charId: 'range-large', role: 'user', type: 'text', content: `记录${i}`, timestamp: 1700000000000 + i });
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
        });
        const latest = await loadRangeMessagePage('range-large');
        expect(latest.messages).toHaveLength(50);
        expect(latest.messages[0].content).toBe(`记录${total - 50}`);
        expect(latest.hasMore).toBe(true);
        const older = await loadRangeMessagePage('range-large', { beforeId: latest.messages[0].id });
        expect(older.messages.at(-1)?.content).toBe(`记录${total - 51}`);
        const newer = await loadRangeMessagePage('range-large', { afterId: older.messages.at(-1)!.id });
        expect(newer.messages).toEqual(latest.messages);
        expect(newer.hasMore).toBe(false);
    });
    it('全文/日期搜索按需匹配，预览不保留长正文和媒体，选区可跨过其他角色消息', async () => {
        const first = await DB.saveMessage({ charId: 'range-search', role: 'user', type: 'text', content: '长'.repeat(200) + '生日', timestamp: new Date(2026, 5, 22).getTime() });
        await DB.saveMessage({ charId: 'range-other', role: 'user', type: 'text', content: '别人的正文' });
        const last = await DB.saveMessage({ charId: 'range-search', role: 'assistant', type: 'image', content: 'data:image/png;base64,' + 'A'.repeat(100000) });
        const found = await loadRangeMessagePage('range-search', { query: '生日' });
        expect(found.messages.map(message => message.id)).toEqual([first]);
        expect(found.messages[0].content.length).toBeLessThanOrEqual(160);
        expect((await loadRangeMessagePage('range-search', { query: '6/22' })).messages[0].id).toBe(first);
        const page = await loadRangeMessagePage('range-search');
        expect(page.messages.at(-1)?.content).toBe('[图片]');
        const contents = await loadRangeMessageContents('range-search', first, last);
        expect(contents.map(message => message.id)).toEqual([first, last]);
        expect(contents[0].content).toContain('生日');
    });
    it('关闭面板或更换查询可以取消读取', async () => {
        const controller = new AbortController(); controller.abort();
        await expect(loadRangeMessagePage('range-large', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('清理入口可选中空消息，手动总结仍跳过空消息', async () => {
        const empty = await DB.saveMessage({ charId: 'range-empty', role: 'user', type: 'text', content: '' });
        const text = await DB.saveMessage({ charId: 'range-empty', role: 'assistant', type: 'text', content: '正文' });
        expect((await loadRangeMessagePage('range-empty')).messages.map(message => message.id)).toEqual([text]);
        const cleanup = await loadRangeMessagePage('range-empty', { includeEmpty: true });
        expect(cleanup.messages.map(message => message.id)).toEqual([empty, text]);
        expect(cleanup.messages[0].content).toBe('[空消息]');
    });

    it('命中在长消息后半段时给出命中处附近的一段', async () => {
        await DB.saveMessage({ charId: 'range-snippet', role: 'user', type: 'text', content: '前'.repeat(500) + '生日' + '后'.repeat(500) });
        const [hit] = (await loadRangeMessagePage('range-snippet', { query: '生日' })).messages;
        expect(hit.content).toContain('前生日后');
        expect(hit.content.length).toBeLessThanOrEqual(160);
    });

    it('清理弹窗没有关键词时列出图片和卡片，查找页只列有可搜文字的', async () => {
        const save = (type: any, content: string, metadata?: any) => DB.saveMessage({ charId: 'range-cards', role: 'user', type, content, metadata });
        const image = await save('image', 'blobref:img-1');
        const card = await save('life_card', '{"module":"exercise"}');
        const text = await save('text', '去看海');
        const cleanup = await loadRangeMessagePage('range-cards', { includeEmpty: true });
        expect(cleanup.messages.map(m => [m.id, m.content])).toEqual([[image, '[图片]'], [card, '[卡片]'], [text, '去看海']]);
        const today = `${new Date().getMonth() + 1}/${new Date().getDate()}`;
        expect((await loadRangeMessagePage('range-cards', { query: today, includeEmpty: true })).messages).toHaveLength(3);
        expect((await loadRangeMessagePage('range-cards', { query: today, searchableOnly: true })).messages.map(m => m.id)).toEqual([text]);
        for (const query of ['img', 'module', 'blobref']) expect((await loadRangeMessagePage('range-cards', { query, includeEmpty: true })).messages).toEqual([]);
    });

    it('聊天界面不显示的消息和秘密小纸条不出现在查找结果里', async () => {
        const save = (type: any, metadata?: any) => DB.saveMessage({ charId: 'range-visible', role: 'assistant', type, content: '去看海', metadata });
        const chat = await save('text');
        await save('text', { source: 'date' }); await save('text', { source: 'call' }); await save('text', { source: 'home' }); await save('secret_note');
        const page = await loadRangeMessagePage('range-visible', { query: '看海', searchableOnly: true, accept: m => isVisibleChatMessage(m) });
        expect(page.messages.map(m => m.id)).toEqual([chat]);
    });

    it('按群查找时保留各自的发言人，不混进成员的私聊', async () => {
        const hit = await DB.saveMessage({ charId: 'range-member', groupId: 'range-group', role: 'assistant', type: 'text', content: '去看海' });
        await DB.saveMessage({ charId: 'range-member', role: 'assistant', type: 'text', content: '去看海' });
        const page = await loadRangeMessagePage('', { groupId: 'range-group', query: '看海', searchableOnly: true });
        expect(page.messages.map(m => [m.id, m.charId])).toEqual([[hit, 'range-member']]);
    });
});
