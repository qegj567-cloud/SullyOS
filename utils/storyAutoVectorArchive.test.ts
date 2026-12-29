import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryTheaterEntry } from '../types';
import { DB } from './db';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { bm25Index } from './memoryPalace/bm25Index';
import { getMemoryEmbeddings } from './memoryPalace/memoryEmbeddings';
import { storeStoryVectorArchive } from './memoryPalace/pipeline';
import { safeFetchJson } from './safeApi';
import { createStoryTheaterDraft, selectStoryArchiveBatch, storyTheaterThreadId } from './storyTheater';
import { runStoryAutoArchive } from './storyTheaterArchive';
import { storyArchiveFloorTimes } from './storyChronology';

vi.mock('./safeApi', async original => ({ ...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./memoryPalace/memoryEmbeddings', () => ({ getMemoryEmbeddings: vi.fn() }));
vi.mock('./memoryPalace/relatedMemories', async original => ({
    ...await original<typeof import('./memoryPalace/relatedMemories')>(), fetchRelatedMemoriesForExtraction: async () => [],
}));

const api = { baseUrl: 'https://example.invalid/v1', apiKey: 'test', model: 'test' };
const embedding = { ...api, dimensions: 2 };
const reply = (content: string) => ({ choices: [{ finish_reason: 'stop', message: { content } }] });
const fetchModel = vi.mocked(safeFetchJson);
const embed = vi.mocked(getMemoryEmbeddings);
const event = JSON.stringify([{ content: '归还玉佩', room: 'living_room' }]);
let entry: StoryTheaterEntry;
let thread: string;
let seq = 0;

async function floor(content: string) {
    return DB.saveMessage({ charId: thread, type: 'text', role: 'assistant', content, timestamp: Date.now(), metadata: { source: 'story_theater' } });
}
function archive() {
    return runStoryAutoArchive(entry.id, async (fresh, rows, history) => {
        const batch = selectStoryArchiveBatch(rows, fresh.archiveAfter, fresh.archiveKeepRecent ?? 5);
        if (!batch.length) return null;
        return { strategy: 'vector', batch, storeVectors: commit => storeStoryVectorArchive(
            batch, fresh.title, embedding, api, '用户', undefined, storyArchiveFloorTimes(fresh, history, batch), commit,
        ) };
    });
}
async function expectPending() {
    expect((await DB.getStoryTheaters()).find(item => item.id === entry.id)?.archives).toEqual([]);
    expect(await MemoryNodeDB.getByCharId(thread)).toEqual([]);
    expect(await MemoryVectorDB.getAllByCharId(thread)).toEqual([]);
    expect((await DB.getMessagesByCharId(thread, true)).every(m => !m.metadata?.theaterArchived)).toBe(true);
}

beforeEach(async () => {
    entry = { ...createStoryTheaterDraft(), id: 'auto-vector-' + (++seq), title: '侠梦', archiveStrategy: 'vector', archiveAfter: 2, archiveKeepRecent: 1 };
    thread = storyTheaterThreadId(entry.id);
    await DB.saveStoryTheater(entry);
    await floor('梦里还玉');
    await floor('梦醒');
    fetchModel.mockReset().mockResolvedValue(reply(event));
    embed.mockReset().mockImplementation(async nodes => nodes.map(() => Float32Array.of(1, 0)));
});

describe('虚构剧场未校对的自动向量归档', () => {
    it('按楼层仅提交一次，相近事件各自保有自己的可召回节点', async () => {
        const first = await archive();
        expect(first?.archives[0].memoryNodeIds).toHaveLength(1);
        expect(await archive()).toBeNull();
        await floor('新一轮梦里再还玉');
        const second = await archive();
        const ids = second!.archives.flatMap(box => box.memoryNodeIds ?? []);
        expect(new Set(ids).size).toBe(2);
        expect((await MemoryNodeDB.getByCharId(thread)).map(node => node.id).sort()).toEqual(ids.sort());
        expect((await MemoryVectorDB.getAllByCharId(thread)).map(vector => vector.memoryId).sort()).toEqual(ids);
        expect(await archive()).toBeNull();
    });
    it.each(['模型请求被拒绝 401', '模型输出超限'])('保留提取失败原因和楼层，可重试：%s', async reason => {
        fetchModel.mockRejectedValueOnce(new Error(reason));
        await expect(archive()).rejects.toThrow(reason);
        await expectPending();
        expect(embed).not.toHaveBeenCalled();
        expect((await archive())?.archives).toHaveLength(1);
    });
    it('模型单独返回一条纠正时照常归档', async () => {
        fetchModel.mockResolvedValueOnce(reply(JSON.stringify([{ content: '归还玉佩', room: 'living_room' }, { correct: 'O0', note: '玉佩是假的' }])));
        expect((await archive())?.archives[0].memoryNodeIds).toHaveLength(1);
    });
    it('提取为空或 Embedding 报错不折叠原文', async () => {
        fetchModel.mockResolvedValueOnce(reply('[]'));
        await expect(archive()).rejects.toThrow('没有给出');
        await expectPending();
        embed.mockRejectedValueOnce(new Error('HTTP 429'));
        await expect(archive()).rejects.toThrow('Embedding 向量化失败：HTTP 429');
        await expectPending();
    });
    it('长剧情的后半批提取失败，不写入前半批，也不提前折叠楼层', async () => {
        const [a, b] = await DB.getMessagesByCharId(thread, true);
        await DB.updateMessage(a.id, '甲'.repeat(13_000));
        await DB.updateMessage(b.id, '乙'.repeat(13_000));
        await floor('保留的最后一层');
        fetchModel.mockResolvedValueOnce(reply(event)).mockResolvedValueOnce(reply('[{"content":"半个条目"'));
        await expect(archive()).rejects.toThrow('完整 JSON');
        expect(embed).not.toHaveBeenCalled();
        await expectPending();
    });
    it.each(['更新原文', '更新归档设置', '切换归档策略'])('向量等待期间%s不遗留节点和向量', async change => {
        embed.mockImplementationOnce(async () => {
            if (change === '更新原文') {
                const rows = await DB.getMessagesByCharId(thread, true);
                await DB.updateMessage(rows[0].id, '改写为赠剑');
            } else {
                await DB.saveStoryTheater(change === '更新归档设置' ? { ...entry, archiveAfter: 20 } : { ...entry, archiveStrategy: 'summary' });
            }
            return [Float32Array.of(1, 0)];
        });
        await expect(archive()).rejects.toThrow('变更');
        await expectPending();
    });
    it('剧情事务中断，节点、向量、楼层和归档回执一起回滚', async () => {
        const add = IDBObjectStore.prototype.add;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function(this: IDBObjectStore, ...args: Parameters<typeof add>) {
            const req = add.apply(this, args);
            if (this.name === 'memory_vectors') req.addEventListener('success', () => this.transaction.abort());
            return req;
        });
        try { await expect(archive()).rejects.toThrow(); } finally { spy.mockRestore(); }
        await expectPending();
        expect((await archive())?.archives).toHaveLength(1);
    });
    it('整理时另一个窗口删掉最近楼层，重新检查归档门槛', async () => {
        embed.mockImplementationOnce(async () => {
            const rows = await DB.getMessagesByCharId(thread, true);
            await DB.deleteMessages([rows[1].id]);
            return [Float32Array.of(1, 0)];
        });
        await expect(archive()).rejects.toThrow('层数已变更');
        await expectPending();
    });
    it('已提交后索引刷新出错不误报保存失败，也不重复归档', async () => {
        const index = vi.spyOn(bm25Index, 'onNodesSaved').mockImplementationOnce(() => { throw new Error('index refresh failed'); });
        try { expect((await archive())?.archives).toHaveLength(1); } finally { index.mockRestore(); }
        expect(await archive()).toBeNull();
        expect(await MemoryNodeDB.getByCharId(thread)).toHaveLength(1);
        expect(await MemoryVectorDB.getAllByCharId(thread)).toHaveLength(1);
    });
});
